//! Plain terminal transports — Telnet, serial ports and local shells. They feed the same
//! xterm.js view as SSH through `term_data_{tabId}` / `term_closed_{tabId}`
//! events and the shared `term_send_input` / `term_resize` / `term_disconnect`
//! commands.

use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, Mutex};

use crate::ClosedEvent;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

pub enum TermCmd {
    Input(String),
    Resize { cols: u16, rows: u16 },
    Disconnect,
}

pub struct TermConn {
    id: u64,
    tx: mpsc::Sender<TermCmd>,
}

#[derive(Default)]
pub struct TermState(pub Arc<Mutex<HashMap<String, TermConn>>>);

static CONN_SEQ: AtomicU64 = AtomicU64::new(1);

fn data_event(tab_id: &str) -> String {
    format!("term_data_{tab_id}")
}

fn echo_event(tab_id: &str) -> String {
    format!("term_echo_{tab_id}")
}

fn closed_event(tab_id: &str) -> String {
    format!("term_closed_{tab_id}")
}

/// Registers a new connection for the tab, closing a previous one if any.
async fn register(state: &TermState, tab_id: &str, tx: mpsc::Sender<TermCmd>) -> u64 {
    let id = CONN_SEQ.fetch_add(1, Ordering::Relaxed);
    if let Some(old) = state.0.lock().await.insert(tab_id.to_string(), TermConn { id, tx }) {
        let _ = old.tx.send(TermCmd::Disconnect).await;
    }
    id
}

/// Called when the remote side went away: forget the connection (unless the tab
/// has already reconnected) and tell the frontend why.
fn report_closed(
    app: &AppHandle,
    map: &Mutex<HashMap<String, TermConn>>,
    tab_id: &str,
    conn_id: u64,
    event: ClosedEvent,
) {
    let mut map = map.blocking_lock();
    if map.get(tab_id).is_some_and(|c| c.id == conn_id) {
        map.remove(tab_id);
        drop(map);
        let _ = app.emit(&closed_event(tab_id), event);
    }
}

// ─── UTF-8 stream decoding ────────────────────────────────────────────────────

/// Decodes a byte stream as UTF-8, carrying a multi-byte sequence split across
/// reads over to the next chunk instead of turning it into garbage.
#[derive(Default)]
pub(crate) struct Utf8Stream {
    pending: Vec<u8>,
}

impl Utf8Stream {
    pub(crate) fn decode(&mut self, chunk: &[u8]) -> String {
        self.pending.extend_from_slice(chunk);
        let mut out = String::new();
        loop {
            match std::str::from_utf8(&self.pending) {
                Ok(s) => {
                    out.push_str(s);
                    self.pending.clear();
                    break;
                }
                Err(e) => {
                    let valid = e.valid_up_to();
                    out.push_str(std::str::from_utf8(&self.pending[..valid]).unwrap_or_default());
                    match e.error_len() {
                        Some(bad) => {
                            out.push('\u{FFFD}');
                            self.pending.drain(..valid + bad);
                        }
                        None => {
                            // Incomplete sequence at the end — wait for more bytes
                            self.pending.drain(..valid);
                            break;
                        }
                    }
                }
            }
        }
        out
    }
}

// ─── Telnet protocol ──────────────────────────────────────────────────────────

const IAC: u8 = 255;
const DONT: u8 = 254;
const DO: u8 = 253;
const WONT: u8 = 252;
const WILL: u8 = 251;
const SB: u8 = 250;
const SE: u8 = 240;

const OPT_BINARY: u8 = 0;
const OPT_ECHO: u8 = 1;
const OPT_SGA: u8 = 3;
const OPT_TTYPE: u8 = 24;
const OPT_NAWS: u8 = 31;

const TTYPE_IS: u8 = 0;
const TTYPE_SEND: u8 = 1;
const TERMINAL_TYPE: &[u8] = b"XTERM-256COLOR";

#[derive(Clone, Copy)]
enum ParseState {
    Data,
    Iac,
    Negotiate(u8),
    Sub,
    SubIac,
}

/// Minimal Telnet client side (RFC 854): strips protocol commands out of the data
/// stream and answers option negotiation. Supports terminal type, window size
/// (NAWS), binary mode, suppress-go-ahead and server echo; refuses the rest.
struct Telnet {
    state: ParseState,
    sub: Vec<u8>,
    /// Options we perform (we said WILL)
    local: HashSet<u8>,
    /// Options the server performs (we said DO)
    remote: HashSet<u8>,
    cols: u16,
    rows: u16,
    /// Last input byte was CR — swallow a following LF (CR LF already sent)
    after_cr: bool,
}

impl Telnet {
    fn new(cols: u16, rows: u16) -> Self {
        Self {
            state: ParseState::Data,
            sub: Vec::new(),
            local: HashSet::new(),
            remote: HashSet::new(),
            cols,
            rows,
            after_cr: false,
        }
    }

    /// Splits incoming bytes into terminal data and protocol replies to send back.
    fn feed(&mut self, input: &[u8], data: &mut Vec<u8>, reply: &mut Vec<u8>) {
        for &b in input {
            self.state = match self.state {
                ParseState::Data if b == IAC => ParseState::Iac,
                ParseState::Data => {
                    data.push(b);
                    ParseState::Data
                }
                ParseState::Iac => match b {
                    IAC => {
                        data.push(IAC);
                        ParseState::Data
                    }
                    WILL | WONT | DO | DONT => ParseState::Negotiate(b),
                    SB => {
                        self.sub.clear();
                        ParseState::Sub
                    }
                    _ => ParseState::Data, // NOP, GA, AYT, ... — nothing to do
                },
                ParseState::Negotiate(cmd) => {
                    self.negotiate(cmd, b, reply);
                    ParseState::Data
                }
                ParseState::Sub if b == IAC => ParseState::SubIac,
                ParseState::Sub => {
                    self.sub.push(b);
                    ParseState::Sub
                }
                ParseState::SubIac => match b {
                    SE => {
                        self.subnegotiate(reply);
                        ParseState::Data
                    }
                    IAC => {
                        self.sub.push(IAC);
                        ParseState::Sub
                    }
                    _ => ParseState::Sub,
                },
            };
        }
    }

    /// Replies only on state changes, so negotiation can't loop (RFC 1143 spirit).
    fn negotiate(&mut self, cmd: u8, opt: u8, reply: &mut Vec<u8>) {
        match cmd {
            DO if matches!(opt, OPT_BINARY | OPT_SGA | OPT_TTYPE | OPT_NAWS) => {
                if self.local.insert(opt) {
                    reply.extend([IAC, WILL, opt]);
                    if opt == OPT_NAWS {
                        self.write_naws(reply);
                    }
                }
            }
            DO => reply.extend([IAC, WONT, opt]),
            DONT => {
                if self.local.remove(&opt) {
                    reply.extend([IAC, WONT, opt]);
                }
            }
            WILL if matches!(opt, OPT_BINARY | OPT_ECHO | OPT_SGA) => {
                if self.remote.insert(opt) {
                    reply.extend([IAC, DO, opt]);
                }
            }
            WILL => reply.extend([IAC, DONT, opt]),
            WONT => {
                if self.remote.remove(&opt) {
                    reply.extend([IAC, DONT, opt]);
                }
            }
            _ => {}
        }
    }

    fn subnegotiate(&mut self, reply: &mut Vec<u8>) {
        if self.sub.as_slice() == [OPT_TTYPE, TTYPE_SEND] {
            reply.extend([IAC, SB, OPT_TTYPE, TTYPE_IS]);
            reply.extend_from_slice(TERMINAL_TYPE);
            reply.extend([IAC, SE]);
        }
    }

    fn write_naws(&self, out: &mut Vec<u8>) {
        out.extend([IAC, SB, OPT_NAWS]);
        for byte in [self.cols.to_be_bytes(), self.rows.to_be_bytes()].concat() {
            out.push(byte);
            if byte == IAC {
                out.push(IAC);
            }
        }
        out.extend([IAC, SE]);
    }

    /// The server echoes what the user types (it said WILL ECHO and we agreed).
    /// Without that, the client has to show typed characters itself.
    fn remote_echo(&self) -> bool {
        self.remote.contains(&OPT_ECHO)
    }

    fn resize(&mut self, cols: u16, rows: u16, out: &mut Vec<u8>) {
        self.cols = cols;
        self.rows = rows;
        if self.local.contains(&OPT_NAWS) {
            self.write_naws(out);
        }
    }

    /// Encodes user input: escapes IAC and sends Enter as the Telnet newline CR LF.
    fn encode_input(&mut self, input: &str, out: &mut Vec<u8>) {
        for &b in input.as_bytes() {
            let after_cr = std::mem::replace(&mut self.after_cr, b == b'\r');
            match b {
                IAC => out.extend([IAC, IAC]),
                b'\r' => out.extend(b"\r\n"),
                b'\n' if after_cr => {}
                _ => out.push(b),
            }
        }
    }
}

#[tauri::command]
pub async fn telnet_connect(
    app: AppHandle,
    tab_id: String,
    host: String,
    port: u16,
    cols: u16,
    rows: u16,
    term_state: State<'_, TermState>,
) -> Result<(), String> {
    let stream = tokio::time::timeout(CONNECT_TIMEOUT, TcpStream::connect((host.as_str(), port)))
        .await
        .map_err(|_| format!("Connection to {host}:{port} timed out"))?
        .map_err(|e| format!("Failed to connect to {host}:{port}: {e}"))?;
    let _ = stream.set_nodelay(true);
    let (mut rd, mut wr) = stream.into_split();

    let (tx, mut rx) = mpsc::channel::<TermCmd>(64);
    let conn_id = register(&term_state, &tab_id, tx).await;
    let map = term_state.0.clone();

    tokio::spawn(async move {
        let mut telnet = Telnet::new(cols, rows);
        let mut utf8 = Utf8Stream::default();
        let mut buf = vec![0u8; 8192];

        // None: the server closed the connection (e.g. logout); Some: it failed
        let reason: Option<String> = loop {
            tokio::select! {
                read = rd.read(&mut buf) => match read {
                    Ok(0) => break None,
                    Ok(n) => {
                        let (mut data, mut reply) = (Vec::new(), Vec::new());
                        let echo_before = telnet.remote_echo();
                        telnet.feed(&buf[..n], &mut data, &mut reply);
                        if telnet.remote_echo() != echo_before {
                            // Tells the terminal whether to echo typed input locally
                            let _ = app.emit(&echo_event(&tab_id), telnet.remote_echo());
                        }
                        if !reply.is_empty() {
                            if let Err(e) = wr.write_all(&reply).await {
                                break Some(e.to_string());
                            }
                        }
                        if !data.is_empty() {
                            let _ = app.emit(&data_event(&tab_id), utf8.decode(&data));
                        }
                    }
                    Err(e) => break Some(e.to_string()),
                },
                cmd = rx.recv() => match cmd {
                    Some(TermCmd::Input(text)) => {
                        let mut out = Vec::new();
                        telnet.encode_input(&text, &mut out);
                        if let Err(e) = wr.write_all(&out).await {
                            break Some(e.to_string());
                        }
                    }
                    Some(TermCmd::Resize { cols, rows }) => {
                        let mut out = Vec::new();
                        telnet.resize(cols, rows, &mut out);
                        if !out.is_empty() {
                            let _ = wr.write_all(&out).await;
                        }
                    }
                    Some(TermCmd::Disconnect) | None => {
                        let _ = wr.shutdown().await;
                        return;
                    }
                },
            }
        };

        let app2 = app.clone();
        let _ = tokio::task::spawn_blocking(move || {
            let event = ClosedEvent { lost: reason.is_some(), message: reason };
            report_closed(&app2, &map, &tab_id, conn_id, event)
        })
        .await;
    });

    Ok(())
}

// ─── Serial ports ─────────────────────────────────────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SerialPortDto {
    name: String,
    description: String,
}

#[tauri::command]
pub async fn serial_list_ports() -> Result<Vec<SerialPortDto>, String> {
    let ports = tokio::task::spawn_blocking(serialport::available_ports)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;

    let mut list: Vec<SerialPortDto> = ports
        .into_iter()
        .map(|p| {
            let description = match p.port_type {
                serialport::SerialPortType::UsbPort(usb) => {
                    let parts: Vec<String> =
                        [usb.manufacturer, usb.product].into_iter().flatten().collect();
                    if parts.is_empty() {
                        format!("USB {:04x}:{:04x}", usb.vid, usb.pid)
                    } else {
                        parts.join(" ")
                    }
                }
                serialport::SerialPortType::BluetoothPort => "Bluetooth".to_string(),
                serialport::SerialPortType::PciPort => "PCI".to_string(),
                serialport::SerialPortType::Unknown => String::new(),
            };
            SerialPortDto { name: p.port_name, description }
        })
        .collect();
    list.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(list)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SerialConfig {
    path: String,
    baud_rate: u32,
    data_bits: Option<u8>,
    parity: Option<String>,
    stop_bits: Option<u8>,
    flow_control: Option<String>,
}

fn open_serial(cfg: &SerialConfig) -> Result<Box<dyn serialport::SerialPort>, String> {
    use serialport::{DataBits, FlowControl, Parity, StopBits};

    let data_bits = match cfg.data_bits.unwrap_or(8) {
        5 => DataBits::Five,
        6 => DataBits::Six,
        7 => DataBits::Seven,
        _ => DataBits::Eight,
    };
    let parity = match cfg.parity.as_deref() {
        Some("odd") => Parity::Odd,
        Some("even") => Parity::Even,
        _ => Parity::None,
    };
    let stop_bits = match cfg.stop_bits {
        Some(2) => StopBits::Two,
        _ => StopBits::One,
    };
    let flow_control = match cfg.flow_control.as_deref() {
        Some("software") => FlowControl::Software,
        Some("hardware") => FlowControl::Hardware,
        _ => FlowControl::None,
    };

    serialport::new(&cfg.path, cfg.baud_rate)
        .data_bits(data_bits)
        .parity(parity)
        .stop_bits(stop_bits)
        .flow_control(flow_control)
        // Short read timeout so the reader thread notices a disconnect quickly
        .timeout(Duration::from_millis(100))
        .open()
        .map_err(|e| format!("Failed to open {}: {e}", cfg.path))
}

#[tauri::command]
pub async fn serial_connect(
    app: AppHandle,
    tab_id: String,
    config: SerialConfig,
    term_state: State<'_, TermState>,
) -> Result<(), String> {
    if config.path.trim().is_empty() {
        return Err("No serial port selected".to_string());
    }
    // A port can only be opened once — release this tab's previous connection first
    if let Some(old) = term_state.0.lock().await.remove(&tab_id) {
        let _ = old.tx.send(TermCmd::Disconnect).await;
        tokio::time::sleep(Duration::from_millis(250)).await;
    }

    let mut writer = tokio::task::spawn_blocking(move || open_serial(&config))
        .await
        .map_err(|e| e.to_string())??;
    let mut reader = writer.try_clone().map_err(|e| e.to_string())?;

    let (tx, mut rx) = mpsc::channel::<TermCmd>(64);
    let conn_id = register(&term_state, &tab_id, tx).await;
    let map = term_state.0.clone();
    let stop = Arc::new(AtomicBool::new(false));

    // Reader: blocking reads with a short timeout, until stopped or the port fails
    let stop_r = stop.clone();
    std::thread::spawn(move || {
        let mut utf8 = Utf8Stream::default();
        let mut buf = [0u8; 4096];
        let reason = loop {
            if stop_r.load(Ordering::Relaxed) {
                return; // closed by the user
            }
            match reader.read(&mut buf) {
                Ok(0) => {}
                Ok(n) => {
                    let _ = app.emit(&data_event(&tab_id), utf8.decode(&buf[..n]));
                }
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => break e.to_string(),
            }
        };
        stop_r.store(true, Ordering::Relaxed);
        // Unplugged device or driver error — reconnecting may help once it's back
        report_closed(&app, &map, &tab_id, conn_id, ClosedEvent { lost: true, message: Some(reason) });
    });

    // Writer: forwards terminal input; exits on disconnect or when the tab is forgotten
    std::thread::spawn(move || {
        while let Some(cmd) = rx.blocking_recv() {
            match cmd {
                TermCmd::Input(text) => {
                    if writer.write_all(text.as_bytes()).and_then(|_| writer.flush()).is_err() {
                        break;
                    }
                }
                TermCmd::Resize { .. } => {}
                TermCmd::Disconnect => break,
            }
        }
        stop.store(true, Ordering::Relaxed);
    });

    Ok(())
}

// ─── Local terminal ───────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct LocalShell {
    label: String,
    command: String,
}

/// Starts console programs without flashing a console window
#[cfg(windows)]
fn hidden(cmd: &mut std::process::Command) -> &mut std::process::Command {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000) // CREATE_NO_WINDOW
}

fn on_path(program: &str) -> bool {
    std::env::var_os("PATH")
        .is_some_and(|path| std::env::split_paths(&path).any(|dir| dir.join(program).is_file()))
}

/// Shells installed on this machine, the preferred one first.
#[tauri::command]
pub async fn local_shells() -> Result<Vec<LocalShell>, String> {
    tokio::task::spawn_blocking(|| {
        let mut shells = Vec::new();
        let mut add = |label: &str, command: String| shells.push(LocalShell { label: label.to_string(), command });
        #[cfg(windows)]
        {
            if on_path("pwsh.exe") {
                add("PowerShell 7", "pwsh.exe -NoLogo".into());
            }
            add("Windows PowerShell", "powershell.exe -NoLogo".into());
            add("Command Prompt", "cmd.exe".into());
            for root in ["ProgramFiles", "ProgramW6432", "LOCALAPPDATA"] {
                let Some(base) = std::env::var_os(root) else { continue };
                let base = std::path::PathBuf::from(base);
                let bash = [base.join("Git").join("bin").join("bash.exe"), base.join("Programs").join("Git").join("bin").join("bash.exe")]
                    .into_iter()
                    .find(|p| p.is_file());
                if let Some(bash) = bash {
                    add("Git Bash", format!("\"{}\" --login -i", bash.display()));
                    break;
                }
            }
            // `wsl -l -q` prints the distribution names in UTF-16
            if let Ok(out) = hidden(std::process::Command::new("wsl.exe").args(["-l", "-q"])).output() {
                let units: Vec<u16> = out.stdout.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
                for name in String::from_utf16_lossy(&units).lines().map(|l| l.trim_matches(|c: char| c.is_whitespace() || c == '\0')) {
                    if !name.is_empty() {
                        add(&format!("WSL: {name}"), format!("wsl.exe -d \"{name}\" --cd ~"));
                    }
                }
            }
        }
        #[cfg(not(windows))]
        {
            if let Ok(shell) = std::env::var("SHELL") {
                add(&shell.rsplit('/').next().unwrap_or("shell").to_string(), format!("{shell} -l"));
            }
            for shell in ["/bin/bash", "/bin/zsh", "/usr/bin/fish", "/bin/sh"] {
                if std::path::Path::new(shell).is_file() {
                    add(shell.rsplit('/').next().unwrap_or(shell), shell.to_string());
                }
            }
        }
        shells
    })
    .await
    .map_err(|e| e.to_string())
}

/// Splits a command line into words. Double quotes group words; backslashes
/// are kept as they are (they are path separators on Windows).
fn split_command(line: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut word = String::new();
    let mut quoted = false;
    let mut started = false;
    for c in line.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                started = true;
            }
            c if c.is_whitespace() && !quoted => {
                if started {
                    words.push(std::mem::take(&mut word));
                    started = false;
                }
            }
            c => {
                word.push(c);
                started = true;
            }
        }
    }
    if started {
        words.push(word);
    }
    words
}

/// Runs a shell on this machine in a pseudo console (ConPTY on Windows).
#[tauri::command]
pub async fn local_connect(
    app: AppHandle,
    tab_id: String,
    command: String,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    term_state: State<'_, TermState>,
) -> Result<(), String> {
    use portable_pty::{native_pty_system, CommandBuilder, PtySize};

    let argv = split_command(&command);
    let Some((program, args)) = argv.split_first() else {
        return Err("No shell command specified".to_string());
    };
    let size = PtySize { rows: rows.max(1), cols: cols.max(1), pixel_width: 0, pixel_height: 0 };
    let pair = native_pty_system().openpty(size).map_err(|e| e.to_string())?;
    let mut cmd = CommandBuilder::new(program);
    cmd.args(args);
    cmd.env("TERM", "xterm-256color");
    let cwd = cwd.filter(|c| !c.trim().is_empty()).or_else(|| crate::local_home_dir().ok());
    if let Some(dir) = cwd {
        cmd.cwd(dir);
    }
    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Failed to start {program}: {e}"))?;
    drop(pair.slave);
    let master = pair.master;
    let mut reader = master.try_clone_reader().map_err(|e| e.to_string())?;
    let mut writer = master.take_writer().map_err(|e| e.to_string())?;
    let mut killer = child.clone_killer();

    let (tx, mut rx) = mpsc::channel::<TermCmd>(64);
    let conn_id = register(&term_state, &tab_id, tx.clone()).await;
    let map = term_state.0.clone();

    // Output, until the pseudo console is closed
    let app_r = app.clone();
    let tab_r = tab_id.clone();
    std::thread::spawn(move || {
        let mut utf8 = Utf8Stream::default();
        let mut buf = [0u8; 8192];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 {
                break;
            }
            let _ = app_r.emit(&data_event(&tab_r), utf8.decode(&buf[..n]));
        }
    });

    // The shell exited (`exit`, or killed on disconnect). ConPTY keeps the output
    // pipe open until the console is closed, so the writer drops it then.
    std::thread::spawn(move || {
        let code = child.wait().map(|s| s.exit_code()).ok();
        std::thread::sleep(Duration::from_millis(100)); // let the last output through
        let _ = tx.blocking_send(TermCmd::Disconnect);
        let message = code.map(|c| format!("Session ended (exit code {c})"));
        report_closed(&app, &map, &tab_id, conn_id, ClosedEvent { lost: false, message });
    });

    // Input and resizes; owns the console, so leaving this loop closes it
    std::thread::spawn(move || {
        while let Some(cmd) = rx.blocking_recv() {
            match cmd {
                TermCmd::Input(text) => {
                    if writer.write_all(text.as_bytes()).and_then(|_| writer.flush()).is_err() {
                        break;
                    }
                }
                TermCmd::Resize { cols, rows } => {
                    let _ = master.resize(PtySize { rows: rows.max(1), cols: cols.max(1), pixel_width: 0, pixel_height: 0 });
                }
                TermCmd::Disconnect => break,
            }
        }
        let _ = killer.kill();
        drop(writer);
        drop(master);
    });

    Ok(())
}

// ─── Shared terminal commands ─────────────────────────────────────────────────

#[tauri::command]
pub async fn term_send_input(
    tab_id: String,
    data: String,
    term_state: State<'_, TermState>,
) -> Result<(), String> {
    let tx = term_state.0.lock().await.get(&tab_id).map(|c| c.tx.clone());
    if let Some(tx) = tx {
        let _ = tx.send(TermCmd::Input(data)).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn term_resize(
    tab_id: String,
    cols: u16,
    rows: u16,
    term_state: State<'_, TermState>,
) -> Result<(), String> {
    let tx = term_state.0.lock().await.get(&tab_id).map(|c| c.tx.clone());
    if let Some(tx) = tx {
        let _ = tx.send(TermCmd::Resize { cols, rows }).await;
    }
    Ok(())
}

/// Disconnects every Telnet/serial connection (UI restart).
pub async fn disconnect_all(state: &TermState) {
    for (_, conn) in state.0.lock().await.drain() {
        let _ = conn.tx.send(TermCmd::Disconnect).await;
    }
}

#[tauri::command]
pub async fn term_disconnect(
    tab_id: String,
    term_state: State<'_, TermState>,
) -> Result<(), String> {
    if let Some(conn) = term_state.0.lock().await.remove(&tab_id) {
        let _ = conn.tx.send(TermCmd::Disconnect).await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_lines_keep_windows_paths() {
        assert_eq!(
            split_command(r#""C:\Program Files\Git\bin\bash.exe" --login -i"#),
            [r"C:\Program Files\Git\bin\bash.exe", "--login", "-i"]
        );
        assert_eq!(split_command("wsl.exe -d \"Ubuntu 24.04\" --cd ~"), ["wsl.exe", "-d", "Ubuntu 24.04", "--cd", "~"]);
        assert!(split_command("   ").is_empty());
    }

    #[test]
    fn telnet_strips_commands_and_answers_negotiation() {
        let mut t = Telnet::new(80, 24);
        let (mut data, mut reply) = (Vec::new(), Vec::new());
        // "hi" + DO NAWS + WILL ECHO + DO LINEMODE(34) + escaped 0xFF + "!"
        t.feed(
            &[b'h', b'i', IAC, DO, OPT_NAWS, IAC, WILL, OPT_ECHO, IAC, DO, 34, IAC, IAC, b'!'],
            &mut data,
            &mut reply,
        );
        assert_eq!(data, [b'h', b'i', IAC, b'!']);
        assert_eq!(
            reply,
            [
                IAC, WILL, OPT_NAWS, IAC, SB, OPT_NAWS, 0, 80, 0, 24, IAC, SE,
                IAC, DO, OPT_ECHO,
                IAC, WONT, 34,
            ]
        );

        assert!(t.remote_echo(), "server echo accepted");

        // Repeated DO for an enabled option must not be answered again (no loops)
        reply.clear();
        t.feed(&[IAC, DO, OPT_NAWS], &mut data, &mut reply);
        assert!(reply.is_empty());
    }

    #[test]
    fn telnet_server_can_turn_echo_off_again() {
        let mut t = Telnet::new(80, 24);
        let (mut data, mut reply) = (Vec::new(), Vec::new());
        assert!(!t.remote_echo(), "no echo until the server offers it");
        t.feed(&[IAC, WILL, OPT_ECHO], &mut data, &mut reply);
        assert!(t.remote_echo());
        reply.clear();
        t.feed(&[IAC, WONT, OPT_ECHO], &mut data, &mut reply);
        assert!(!t.remote_echo());
        assert_eq!(reply, [IAC, DONT, OPT_ECHO]);
    }

    #[test]
    fn telnet_terminal_type_split_across_reads() {
        let mut t = Telnet::new(80, 24);
        let (mut data, mut reply) = (Vec::new(), Vec::new());
        t.feed(&[IAC, DO, OPT_TTYPE, IAC, SB], &mut data, &mut reply);
        t.feed(&[OPT_TTYPE, TTYPE_SEND, IAC, SE], &mut data, &mut reply);
        let mut expected = vec![IAC, WILL, OPT_TTYPE, IAC, SB, OPT_TTYPE, TTYPE_IS];
        expected.extend_from_slice(TERMINAL_TYPE);
        expected.extend([IAC, SE]);
        assert_eq!(reply, expected);
        assert!(data.is_empty());
    }

    #[test]
    fn telnet_input_newlines_and_iac() {
        let mut t = Telnet::new(80, 24);
        let mut out = Vec::new();
        t.encode_input("ls\r", &mut out);
        t.encode_input("a\r\nb\u{ff}", &mut out); // pasted CRLF must not double
        assert_eq!(out, b"ls\r\na\r\nb\xc3\xbf".to_vec());

        let mut out = Vec::new();
        t.encode_input(std::str::from_utf8(&[0x7f]).unwrap(), &mut out);
        assert_eq!(out, [0x7f]);
    }

    #[test]
    fn utf8_sequence_split_between_chunks() {
        let mut d = Utf8Stream::default();
        let bytes = "привет".as_bytes();
        let mut s = d.decode(&bytes[..3]);
        s += &d.decode(&bytes[3..]);
        assert_eq!(s, "привет");
        assert_eq!(d.decode(&[0xff, b'a']), "\u{FFFD}a");
    }
}
