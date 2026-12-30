use std::collections::HashMap;
use std::future::Future;
use std::io::Read;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use russh::client::{self, AuthResult, Handle, KeyboardInteractiveAuthResponse};
use russh::keys::known_hosts::learn_known_hosts;
use russh::keys::{check_known_hosts, HashAlg, PrivateKeyWithHashAlg};
use russh::{ChannelMsg, MethodKind};
use russh_sftp::client::SftpSession;
use serde::{Deserialize, Serialize};
use suppaftp::{NativeTlsConnector, NativeTlsFtpStream};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{mpsc, oneshot, Mutex};

mod backups;
mod files;
mod document;
mod keys;
mod forward;
mod rdp;
mod vnc;
mod x11;
mod rdp_clipboard;
mod secrets;
mod term;
use forward::{ForwardSpec, ForwardStatus, RemoteForwards};
use secrets::SecretCache;
use term::{TermState, Utf8Stream};

// ─── Managed State ────────────────────────────────────────────────────────────

pub struct SshState(pub Arc<Mutex<HashMap<String, SshConn>>>);
pub struct KbdState(pub Arc<Mutex<HashMap<String, oneshot::Sender<Vec<String>>>>>);
pub struct RdpState(pub Arc<Mutex<HashMap<String, RdpProc>>>);
pub struct SftpState(pub Arc<Mutex<HashMap<String, SftpConn>>>);
#[derive(Default)]
pub struct FtpState(
    Mutex<HashMap<String, FtpConn>>,
    Mutex<HashMap<String, std::sync::Weak<Mutex<()>>>>,
);

impl FtpState {
    // Each blocking command temporarily takes its stream out of the map.
    // Wait for that stream without blocking commands for other connections.
    async fn acquire(&self, id: &str) -> tokio::sync::OwnedMutexGuard<()> {
        let lock = {
            let mut locks = self.1.lock().await;
            locks.retain(|_, entry| entry.strong_count() > 0);
            let entry = locks.entry(id.to_owned()).or_default();
            entry.upgrade().unwrap_or_else(|| {
                let lock = Arc::new(Mutex::new(()));
                *entry = Arc::downgrade(&lock);
                lock
            })
        };
        lock.lock_owned().await
    }
}

pub struct HostKeyState(pub Arc<Mutex<HashMap<String, oneshot::Sender<bool>>>>);

struct SshConn {
    /// Distinguishes this connection from a newer one for the same tab
    id: u64,
    cmd_tx: mpsc::Sender<SshCmd>,
    handle: Arc<Handle<ClientHandler>>,
}

static SSH_CONN_SEQ: AtomicU64 = AtomicU64::new(1);

enum SshCmd {
    Input(String),
    Resize { cols: u32, rows: u32 },
    Disconnect,
}

struct RdpProc {
    kill_tx: mpsc::Sender<()>,
}

struct SftpConn {
    sftp: Arc<SftpSession>,
    handle: Arc<Handle<ClientHandler>>,
    /// Keeps the jump host connection open while the SFTP session lives
    _jump: Option<Handle<ClientHandler>>,
}

struct FtpConn {
    /// Works for plain FTP too: TLS is only switched on by `into_secure`
    inner: NativeTlsFtpStream,
}

/// Tabs whose running transfer the user asked to cancel.
#[derive(Default, Clone)]
pub struct TransferCancel(Arc<std::sync::Mutex<std::collections::HashSet<String>>>);

impl TransferCancel {
    /// Clears a stale request before a new transfer starts.
    fn reset(&self, tab_id: &str) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(tab_id);
    }

    fn is_cancelled(&self, tab_id: &str) -> bool {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).contains(tab_id)
    }
}

const CANCELLED: &str = "Cancelled";

/// Throttles transfer progress events — one per 64 KiB chunk floods the UI.
struct Progress {
    app: AppHandle,
    event: String,
    name: String,
    direction: &'static str,
    total: u64,
    transferred: u64,
    last_emit: Instant,
}

impl Progress {
    fn new(app: &AppHandle, event: String, name: String, direction: &'static str, total: u64) -> Self {
        Self {
            app: app.clone(),
            event,
            name,
            direction,
            total,
            transferred: 0,
            last_emit: Instant::now() - Duration::from_secs(1),
        }
    }

    fn add(&mut self, n: usize) {
        self.transferred += n as u64;
        let done = self.total > 0 && self.transferred >= self.total;
        if done || self.last_emit.elapsed() >= Duration::from_millis(100) {
            self.last_emit = Instant::now();
            let _ = self.app.emit(
                &self.event,
                serde_json::json!({
                    "transferred": self.transferred,
                    "total": self.total,
                    "name": self.name,
                    "direction": self.direction,
                }),
            );
        }
    }
}

fn file_name_of(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default()
}

// ─── Serializable config types ────────────────────────────────────────────────

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SshConfig {
    host: String,
    port: u16,
    username: Option<String>,
    password: Option<String>,
    key_path: Option<String>,
    auth_mode: Option<String>,
    #[serde(default = "default_cols")]
    cols: u32,
    #[serde(default = "default_rows")]
    rows: u32,
    /// Connect through this host (ProxyJump); its own `jump` is ignored
    jump: Option<Box<SshConfig>>,
    /// Keepalive interval in seconds; 0 disables keepalives
    keepalive_secs: Option<u64>,
    #[serde(default)]
    forwards: Vec<ForwardSpec>,
    /// X11 forwarding to this local display (e.g. "localhost:0"); None = off
    #[serde(default)]
    x11_display: Option<String>,
}

fn default_cols() -> u32 {
    80
}

fn default_rows() -> u32 {
    24
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RdpConfig {
    host: String,
    port: Option<u16>,
    username: Option<String>,
    password: Option<String>,
    domain: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    full_screen: Option<bool>,
    color_depth: Option<u32>,
    admin_session: Option<bool>,
    ignore_certificate: Option<bool>,
    redirect_clipboard: Option<bool>,
    redirect_drives: Option<bool>,
    redirect_printers: Option<bool>,
    redirect_audio: Option<bool>,
    gateway_host: Option<String>,
    gateway_port: Option<u16>,
    gateway_username: Option<String>,
    gateway_password: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FtpConfig {
    host:     String,
    port:     u16,
    username: Option<String>,
    password: Option<String>,
    /// Explicit FTPS (AUTH TLS) for the control and data connections
    #[serde(default)]
    tls: bool,
    /// For servers with self-signed certificates — opt-in, off by default
    #[serde(default)]
    accept_invalid_certs: bool,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    name: String,
    path: String,
    is_dir: bool,
    is_symlink: bool,
    size: u64,
    modified: Option<u64>,
    permissions: Option<u32>,
}

// ─── russh client Handler ─────────────────────────────────────────────────────

/// How long to wait for the user to accept/reject an unknown host key.
const HOST_KEY_PROMPT_TIMEOUT: Duration = Duration::from_secs(300);

static HOST_KEY_PROMPT_SEQ: AtomicU64 = AtomicU64::new(1);

pub(crate) struct ClientHandler {
    app: AppHandle,
    host: String,
    port: u16,
    prompts: Arc<Mutex<HashMap<String, oneshot::Sender<bool>>>>,
    remote_forwards: RemoteForwards,
    x11: x11::X11Slot,
}

impl ClientHandler {
    fn new(app: &AppHandle, host: &str, port: u16, hostkey_state: &HostKeyState) -> Self {
        Self {
            app: app.clone(),
            host: host.to_string(),
            port,
            prompts: hostkey_state.0.clone(),
            remote_forwards: RemoteForwards::default(),
            x11: x11::X11Slot::default(),
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct HostKeyPrompt {
    id: String,
    host: String,
    port: u16,
    key_type: String,
    fingerprint: String,
}

impl client::Handler for ClientHandler {
    type Error = anyhow::Error;

    /// The server opened a channel for one of our remote (-R) forwards.
    fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: russh::Channel<client::Msg>,
        _connected_address: &str,
        connected_port: u32,
        _originator_address: &str,
        _originator_port: u32,
        reply: client::ChannelOpenHandle,
        _session: &mut client::Session,
    ) -> impl std::future::Future<Output = Result<(), Self::Error>> + Send {
        let forwards = self.remote_forwards.clone();
        async move {
            reply.accept().await;
            forward::accept_remote(channel, connected_port, &forwards);
            Ok(())
        }
    }

    /// A program on the server opened a window: relay it to the local X server.
    fn server_channel_open_x11(
        &mut self,
        channel: russh::Channel<client::Msg>,
        _originator_address: &str,
        _originator_port: u32,
        reply: client::ChannelOpenHandle,
        _session: &mut client::Session,
    ) -> impl std::future::Future<Output = Result<(), Self::Error>> + Send {
        let slot = self.x11.clone();
        async move {
            reply.accept().await;
            x11::accept(channel, &slot);
            Ok(())
        }
    }

    /// Verifies the server key against ~/.ssh/known_hosts (shared with OpenSSH).
    /// Known key → accept; changed key → refuse; unknown key → ask the user and
    /// remember it on acceptance (trust on first use).
    fn check_server_key(
        &mut self,
        server_key: &russh::keys::PublicKeyOrCertificate,
    ) -> impl std::future::Future<Output = Result<bool, Self::Error>> + Send {
        // A host certificate is checked by its key, like a plain host key
        let key = match server_key {
            russh::keys::PublicKeyOrCertificate::PublicKey { key, .. } => key.clone(),
            russh::keys::PublicKeyOrCertificate::Certificate(cert) => {
                russh::keys::PublicKey::from(cert.public_key().clone())
            }
        };
        let app = self.app.clone();
        let host = self.host.clone();
        let port = self.port;
        let prompts = self.prompts.clone();

        async move {
            let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();

            match check_known_hosts(&host, port, &key) {
                Ok(true) => return Ok(true),
                Err(russh::keys::Error::KeyChanged { line }) => {
                    anyhow::bail!(
                        "HOST KEY VERIFICATION FAILED: the key of {host}:{port} does not match \
                         ~/.ssh/known_hosts (line {line}). The server may have been reinstalled, \
                         or someone may be intercepting the connection. Server key: {fingerprint}. \
                         If the change is expected, remove line {line} from known_hosts and reconnect."
                    );
                }
                // Unknown host, or known_hosts unreadable — ask the user
                Ok(false) | Err(_) => {}
            }

            let id = format!("hk{}", HOST_KEY_PROMPT_SEQ.fetch_add(1, AtomicOrdering::Relaxed));
            let (tx, rx) = oneshot::channel::<bool>();
            prompts.lock().await.insert(id.clone(), tx);

            let payload = HostKeyPrompt {
                id: id.clone(),
                host: host.clone(),
                port,
                key_type: key.algorithm().as_str().to_string(),
                fingerprint,
            };
            if let Err(e) = app.emit("ssh_hostkey_prompt", payload) {
                prompts.lock().await.remove(&id);
                anyhow::bail!("Failed to ask for host key confirmation: {e}");
            }

            let accepted = match tokio::time::timeout(HOST_KEY_PROMPT_TIMEOUT, rx).await {
                Ok(Ok(accepted)) => accepted,
                _ => {
                    prompts.lock().await.remove(&id);
                    false
                }
            };
            if !accepted {
                anyhow::bail!("Host key for {host}:{port} was not accepted");
            }

            // Another connection may have learned the key while we were waiting
            if !matches!(check_known_hosts(&host, port, &key), Ok(true)) {
                if let Err(e) = learn_known_hosts(&host, port, &key) {
                    eprintln!("Failed to save host key to known_hosts: {e}");
                }
            }
            Ok(true)
        }
    }
}

#[tauri::command]
async fn ssh_hostkey_response(
    id: String,
    accept: bool,
    hostkey_state: State<'_, HostKeyState>,
) -> Result<(), String> {
    if let Some(tx) = hostkey_state.0.lock().await.remove(&id) {
        let _ = tx.send(accept);
    }
    Ok(())
}

/// The SSH connection behind a terminal (SSH) or file manager (SFTP) tab.
async fn tab_ssh_handle(
    tab_id: &str,
    ssh_state: &SshState,
    sftp_state: &SftpState,
) -> Result<Arc<Handle<ClientHandler>>, String> {
    if let Some(conn) = ssh_state.0.lock().await.get(tab_id) {
        return Ok(conn.handle.clone());
    }
    sftp_state
        .0
        .lock()
        .await
        .get(tab_id)
        .map(|c| c.handle.clone())
        .ok_or_else(|| "Connection not found".to_string())
}

/// Round-trip time of an SSH-level ping over an existing SSH or SFTP connection, in ms.
#[tauri::command]
async fn ssh_ping(
    tab_id: String,
    ssh_state: State<'_, SshState>,
    sftp_state: State<'_, SftpState>,
) -> Result<u64, String> {
    let handle = tab_ssh_handle(&tab_id, &ssh_state, &sftp_state).await?;
    let started = Instant::now();
    tokio::time::timeout(Duration::from_secs(5), handle.send_ping())
        .await
        .map_err(|_| "Ping timed out".to_string())?
        .map_err(|e| e.to_string())?;
    Ok(started.elapsed().as_millis() as u64)
}

const EXEC_TIMEOUT: Duration = Duration::from_secs(5);
const EXEC_MAX_OUTPUT: usize = 256 * 1024;

/// Runs a short command in its own channel of the tab's SSH connection and
/// returns its stdout (used by the server monitor). It reuses the existing
/// authenticated connection: no new login, nothing in the shell history.
#[tauri::command]
async fn ssh_exec(
    tab_id: String,
    command: String,
    ssh_state: State<'_, SshState>,
    sftp_state: State<'_, SftpState>,
) -> Result<String, String> {
    let handle = tab_ssh_handle(&tab_id, &ssh_state, &sftp_state).await?;

    let run = async move {
        let mut channel = handle.channel_open_session().await.map_err(|e| e.to_string())?;
        channel.exec(true, command).await.map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        let mut exit: Option<u32> = None;
        while let Some(msg) = channel.wait().await {
            match msg {
                ChannelMsg::Data { ref data } => {
                    if out.len() + data.len() > EXEC_MAX_OUTPUT {
                        return Err("Command output is too large".to_string());
                    }
                    out.extend_from_slice(data);
                }
                ChannelMsg::ExitStatus { exit_status } => exit = Some(exit_status),
                ChannelMsg::Eof | ChannelMsg::Close => break,
                _ => {}
            }
        }
        match exit {
            Some(0) | None => Ok(String::from_utf8_lossy(&out).into_owned()),
            Some(code) => Err(format!("Command exited with code {code}")),
        }
    };
    tokio::time::timeout(EXEC_TIMEOUT, run)
        .await
        .map_err(|_| "Command timed out".to_string())?
}

// ─── SSH connection setup ─────────────────────────────────────────────────────

const SSH_CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const DEFAULT_KEEPALIVE_SECS: u64 = 30;
/// Missed keepalive replies before the connection is considered dead
const KEEPALIVE_MAX: usize = 3;

fn ssh_client_config(keepalive_secs: Option<u64>) -> Arc<client::Config> {
    let secs = keepalive_secs.unwrap_or(DEFAULT_KEEPALIVE_SECS);
    Arc::new(client::Config {
        keepalive_interval: (secs > 0).then(|| Duration::from_secs(secs.max(5))),
        keepalive_max: KEEPALIVE_MAX,
        ..Default::default()
    })
}

async fn tcp_connect(host: &str, port: u16) -> anyhow::Result<tokio::net::TcpStream> {
    let stream = tokio::time::timeout(SSH_CONNECT_TIMEOUT, tokio::net::TcpStream::connect((host, port)))
        .await
        .map_err(|_| anyhow::anyhow!("Connection to {host}:{port} timed out"))?
        .map_err(|e| anyhow::anyhow!("Failed to connect to {host}:{port}: {e}"))?;
    let _ = stream.set_nodelay(true);
    Ok(stream)
}

/// An authenticated SSH connection, possibly tunnelled through a jump host.
struct SshLink {
    handle: Handle<ClientHandler>,
    /// Must outlive `handle`: the target connection runs inside it
    jump: Option<Handle<ClientHandler>>,
    remote_forwards: RemoteForwards,
    x11: x11::X11Slot,
}

async fn open_ssh(
    app: &AppHandle,
    tab_id: &str,
    config: &SshConfig,
    kbd_state: &Arc<Mutex<HashMap<String, oneshot::Sender<Vec<String>>>>>,
    hostkey_state: &HostKeyState,
) -> anyhow::Result<SshLink> {
    let ssh_cfg = ssh_client_config(config.keepalive_secs);
    let handler = ClientHandler::new(app, &config.host, config.port, hostkey_state);
    let remote_forwards = handler.remote_forwards.clone();
    let x11 = handler.x11.clone();
    let username = config.username.clone().unwrap_or_else(|| "root".to_string());

    let (mut handle, jump) = match &config.jump {
        None => {
            let stream = tcp_connect(&config.host, config.port).await?;
            (client::connect_stream(ssh_cfg, stream, handler).await?, None)
        }
        Some(jump) => {
            let label = format!("jump host {}", jump.host);
            let jump_user = jump.username.clone().unwrap_or_else(|| "root".to_string());
            let stream = tcp_connect(&jump.host, jump.port)
                .await
                .map_err(|e| anyhow::anyhow!("{label}: {e}"))?;
            let jump_handler = ClientHandler::new(app, &jump.host, jump.port, hostkey_state);
            let mut jump_handle = client::connect_stream(ssh_cfg.clone(), stream, jump_handler)
                .await
                .map_err(|e| anyhow::anyhow!("{label}: {e}"))?;
            authenticate(&mut jump_handle, &jump_user, jump, app, tab_id, kbd_state, Some(&label))
                .await
                .map_err(|e| anyhow::anyhow!("{label}: {e}"))?;

            let channel = jump_handle
                .channel_open_direct_tcpip(config.host.as_str(), config.port as u32, "127.0.0.1", 0)
                .await
                .map_err(|e| {
                    anyhow::anyhow!("{label} can't reach {}:{}: {e}", config.host, config.port)
                })?;
            let handle = client::connect_stream(ssh_cfg, channel.into_stream(), handler).await?;
            (handle, Some(jump_handle))
        }
    };

    authenticate(&mut handle, &username, config, app, tab_id, kbd_state, None).await?;
    Ok(SshLink { handle, jump, remote_forwards, x11 })
}

/// Why an interactive SSH/terminal session ended — `lost` means the connection
/// dropped (worth reconnecting), otherwise the remote side closed it on purpose.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClosedEvent {
    pub lost: bool,
    pub message: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SshConnected {
    forwards: Vec<ForwardStatus>,
}

// ─── SSH Commands ─────────────────────────────────────────────────────────────

#[tauri::command]
async fn ssh_connect(
    app: AppHandle,
    tab_id: String,
    config: SshConfig,
    ssh_state: State<'_, SshState>,
    kbd_state: State<'_, KbdState>,
    hostkey_state: State<'_, HostKeyState>,
) -> Result<SshConnected, String> {
    if let Some(conn) = ssh_state.0.lock().await.remove(&tab_id) {
        let _ = conn.cmd_tx.send(SshCmd::Disconnect).await;
    }

    let SshLink { handle, jump, remote_forwards, x11 } =
        open_ssh(&app, &tab_id, &config, &kbd_state.0, &hostkey_state)
            .await
            .map_err(|e| e.to_string())?;

    let mut channel = handle.channel_open_session().await.map_err(|e| e.to_string())?;
    // Marks the shell's processes so the sidebar can find its working directory
    // (files::terminal_cwd). Servers that don't accept the variable just ignore it
    let _ = channel.set_env(false, files::TAB_ENV, tab_id.as_str()).await;
    channel
        .request_pty(false, "xterm-256color", config.cols, config.rows, 0, 0, &[])
        .await
        .map_err(|e| e.to_string())?;
    if let Some(display) = config.x11_display.as_deref().filter(|d| !d.trim().is_empty()) {
        let target = x11::X11Target::parse(display)?;
        channel
            .request_x11(false, false, x11::AUTH_PROTOCOL, target.cookie_hex(), target.screen)
            .await
            .map_err(|e| e.to_string())?;
        *x11.lock().unwrap_or_else(|e| e.into_inner()) = Some(target);
    }
    channel.request_shell(false).await.map_err(|e| e.to_string())?;

    let handle = Arc::new(handle);
    let (forward_tasks, forwards) = forward::start(handle.clone(), &config.forwards, &remote_forwards).await;

    let conn_id = SSH_CONN_SEQ.fetch_add(1, AtomicOrdering::Relaxed);
    let (cmd_tx, mut cmd_rx) = mpsc::channel::<SshCmd>(32);
    ssh_state
        .0
        .lock()
        .await
        .insert(tab_id.clone(), SshConn { id: conn_id, cmd_tx, handle: handle.clone() });

    let ssh_state2 = ssh_state.0.clone();

    tokio::spawn(async move {
        // Keep the session, the jump host and the forwards alive with the shell
        let _session = handle;
        let _jump = jump;
        let _forwards = forward_tasks;
        let data_event = format!("ssh_data_{tab_id}");
        let mut utf8 = Utf8Stream::default();
        let mut exit_status: Option<u32> = None;

        let closed = loop {
            tokio::select! {
                cmd = cmd_rx.recv() => match cmd {
                    Some(SshCmd::Input(data)) => { let _ = channel.data(data.as_bytes()).await; }
                    Some(SshCmd::Resize { cols, rows }) => {
                        let _ = channel.window_change(cols, rows, 0, 0).await;
                    }
                    // Closed by the user — nobody to tell
                    Some(SshCmd::Disconnect) | None => { let _ = channel.close().await; break None; }
                },
                msg = channel.wait() => match msg {
                    Some(ChannelMsg::Data { ref data }) | Some(ChannelMsg::ExtendedData { ref data, .. }) => {
                        let _ = app.emit(&data_event, utf8.decode(data));
                    }
                    Some(ChannelMsg::ExitStatus { exit_status: code }) => exit_status = Some(code),
                    Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) => break Some(ClosedEvent {
                        lost: false,
                        message: exit_status.map(|c| format!("Session ended (exit code {c})")),
                    }),
                    // The SSH connection itself is gone: network drop or keepalive timeout
                    None => break Some(ClosedEvent {
                        lost: exit_status.is_none(),
                        message: if exit_status.is_none() { Some("Connection lost".into()) } else { None },
                    }),
                    _ => {}
                }
            }
        };

        let mut map = ssh_state2.lock().await;
        if map.get(&tab_id).is_some_and(|c| c.id == conn_id) {
            map.remove(&tab_id);
        }
        drop(map);
        if let Some(event) = closed {
            let _ = app.emit(&format!("ssh_closed_{tab_id}"), event);
        }
    });

    Ok(SshConnected { forwards })
}

#[tauri::command]
async fn ssh_send_input(
    tab_id: String,
    data: String,
    ssh_state: State<'_, SshState>,
) -> Result<(), String> {
    if let Some(conn) = ssh_state.0.lock().await.get(&tab_id) {
        let _ = conn.cmd_tx.send(SshCmd::Input(data)).await;
    }
    Ok(())
}

#[tauri::command]
async fn ssh_resize(
    tab_id: String,
    cols: u32,
    rows: u32,
    ssh_state: State<'_, SshState>,
) -> Result<(), String> {
    if let Some(conn) = ssh_state.0.lock().await.get(&tab_id) {
        let _ = conn.cmd_tx.send(SshCmd::Resize { cols, rows }).await;
    }
    Ok(())
}

#[tauri::command]
async fn ssh_disconnect(tab_id: String, ssh_state: State<'_, SshState>) -> Result<(), String> {
    if let Some(conn) = ssh_state.0.lock().await.remove(&tab_id) {
        let _ = conn.cmd_tx.send(SshCmd::Disconnect).await;
    }
    Ok(())
}

#[tauri::command]
async fn ssh_keyboard_response(
    tab_id: String,
    answers: Vec<String>,
    kbd_state: State<'_, KbdState>,
) -> Result<(), String> {
    if let Some(tx) = kbd_state.0.lock().await.remove(&tab_id) {
        let _ = tx.send(answers);
    }
    Ok(())
}

// ─── SSH auth helpers ─────────────────────────────────────────────────────────

/// `label` names the host in credential prompts when it isn't the tab's own
/// host (the jump host).
async fn authenticate(
    handle: &mut Handle<ClientHandler>,
    username: &str,
    config: &SshConfig,
    app: &AppHandle,
    tab_id: &str,
    kbd_state: &Arc<Mutex<HashMap<String, oneshot::Sender<Vec<String>>>>>,
    label: Option<&str>,
) -> anyhow::Result<()> {
    // Key-based auth. In this mode the session's password field holds the key passphrase.
    // A key that is missing, unreadable (e.g. PuTTY .ppk) or refused by the server
    // isn't fatal: like OpenSSH, go on to the other methods and ask for a password.
    let key_mode = config.auth_mode.as_deref() == Some("key");
    if key_mode {
        match config.key_path.as_deref().filter(|p| !p.trim().is_empty()) {
            Some(key_path) if key_is_usable(key_path) => {
                let key = load_private_key(key_path, config.password.as_deref(), app, tab_id, kbd_state, label)
                    .await?;
                if try_publickey(handle, username, key).await? {
                    return Ok(());
                }
                eprintln!("Key {key_path} was refused, falling back to other methods");
            }
            Some(key_path) => eprintln!("Key {key_path} can't be used, falling back to other methods"),
            None => {}
        }
    }

    // Password auth. An empty password means "not saved" (e.g. an imported session).
    // In key mode the field is the passphrase, never sent to the server.
    if let Some(pwd) = config.password.as_deref().filter(|p| !p.is_empty() && !key_mode) {
        if matches!(
            handle.authenticate_password(username, pwd).await?,
            AuthResult::Success
        ) {
            return Ok(());
        }
        // Many Ubuntu/Debian servers use keyboard-interactive even with a password
        if kbd_with_password(handle, username, pwd).await? {
            return Ok(());
        }
        // The saved password is outdated (or was typed in for another tab): ask
        // for it instead of failing, the same way as when none is saved
    }

    // No saved credentials. Like OpenSSH: find out what the server accepts, try the
    // user's default keys, then ask for a password.
    let methods = match handle.authenticate_none(username).await? {
        AuthResult::Success => return Ok(()),
        AuthResult::Failure { remaining_methods, .. } => remaining_methods,
    };
    if methods.contains(&MethodKind::PublicKey) && try_default_keys(handle, username).await? {
        return Ok(());
    }
    // Some servers list keyboard-interactive but refuse it straight away — then
    // fall through to the plain password method
    if methods.contains(&MethodKind::KeyboardInteractive)
        && kbd_with_frontend(handle, username, app, tab_id, kbd_state, label).await?
    {
        return Ok(());
    }
    if methods.contains(&MethodKind::Password) {
        return password_with_frontend(handle, username, &config.host, app, tab_id, kbd_state, label)
            .await;
    }
    anyhow::bail!("Public key authentication failed")
}

/// The file exists and holds an OpenSSH/PEM key we can load (possibly encrypted).
fn key_is_usable(path: &str) -> bool {
    std::fs::read_to_string(path).is_ok_and(|text| {
        matches!(
            russh::keys::decode_secret_key(&text, None),
            Ok(_) | Err(russh::keys::Error::KeyIsEncrypted)
        )
    })
}

/// RSA keys need an explicit SHA-2 signature: servers reject the legacy ssh-rsa (SHA-1).
async fn try_publickey(
    handle: &mut Handle<ClientHandler>,
    username: &str,
    key: russh::keys::PrivateKey,
) -> anyhow::Result<bool> {
    let hash = if key.algorithm().is_rsa() {
        // None from the server = no server-sig-algs extension; SHA-256 works almost everywhere
        handle.best_supported_rsa_hash().await?.unwrap_or(Some(HashAlg::Sha256))
    } else {
        None
    };
    let key_with_alg = PrivateKeyWithHashAlg::new(Arc::new(key), hash);
    Ok(matches!(
        handle.authenticate_publickey(username, key_with_alg).await?,
        AuthResult::Success
    ))
}

/// Unencrypted keys at OpenSSH's default locations. Encrypted ones are skipped:
/// asking for the passphrase of a key the user never chose would be confusing.
async fn try_default_keys(handle: &mut Handle<ClientHandler>, username: &str) -> anyhow::Result<bool> {
    let Ok(home) = local_home_dir() else { return Ok(false) };
    for name in ["id_ed25519", "id_ecdsa", "id_rsa"] {
        let path = std::path::Path::new(&home).join(".ssh").join(name);
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        let Ok(key) = russh::keys::decode_secret_key(&text, None) else { continue };
        if try_publickey(handle, username, key).await? {
            return Ok(true);
        }
    }
    Ok(false)
}

const PASSWORD_ATTEMPTS: usize = 3;

/// For servers that accept only the plain "password" method (keyboard-interactive
/// disabled), so the prompt has to come from us rather than from the server.
async fn password_with_frontend(
    handle: &mut Handle<ClientHandler>,
    username: &str,
    host: &str,
    app: &AppHandle,
    tab_id: &str,
    kbd_state: &Arc<Mutex<HashMap<String, oneshot::Sender<Vec<String>>>>>,
    label: Option<&str>,
) -> anyhow::Result<()> {
    for attempt in 0..PASSWORD_ATTEMPTS {
        let prompt = if attempt == 0 {
            format!("Password for {username}@{host}:")
        } else {
            format!("Wrong password. Password for {username}@{host}:")
        };
        let answers =
            ask_frontend(app, tab_id, kbd_state, vec![KbdPrompt { prompt, echo: false }], label)
                .await?;
        let pwd = answers.into_iter().next().unwrap_or_default();
        if pwd.is_empty() {
            anyhow::bail!("Password not entered");
        }
        if matches!(
            handle.authenticate_password(username, &pwd).await?,
            AuthResult::Success
        ) {
            return Ok(());
        }
    }
    anyhow::bail!("Authentication failed")
}

async fn kbd_with_password(
    handle: &mut Handle<ClientHandler>,
    username: &str,
    password: &str,
) -> anyhow::Result<bool> {
    let mut resp = handle.authenticate_keyboard_interactive_start(username, None).await?;
    loop {
        match resp {
            KeyboardInteractiveAuthResponse::Success => return Ok(true),
            KeyboardInteractiveAuthResponse::Failure { .. } => return Ok(false),
            KeyboardInteractiveAuthResponse::InfoRequest { ref prompts, .. } => {
                let answers: Vec<String> = prompts.iter().map(|_| password.to_string()).collect();
                resp = handle.authenticate_keyboard_interactive_respond(answers).await?;
            }
        }
    }
}

const KEY_PASSPHRASE_ATTEMPTS: usize = 3;

/// Loads a private key, decrypting it if needed: first with the saved passphrase
/// (if any), then by asking the user through the keyboard-interactive prompt UI.
async fn load_private_key(
    key_path: &str,
    saved_passphrase: Option<&str>,
    app: &AppHandle,
    tab_id: &str,
    kbd_state: &Arc<Mutex<HashMap<String, oneshot::Sender<Vec<String>>>>>,
    label: Option<&str>,
) -> anyhow::Result<russh::keys::PrivateKey> {
    let text = std::fs::read_to_string(key_path)
        .map_err(|e| anyhow::anyhow!("Failed to read key {key_path}: {e}"))?;

    match russh::keys::decode_secret_key(&text, None) {
        Ok(key) => return Ok(key),
        Err(russh::keys::Error::KeyIsEncrypted) => {}
        Err(e) => anyhow::bail!("Failed to load key {key_path}: {e}"),
    }

    if let Some(pass) = saved_passphrase.filter(|p| !p.is_empty()) {
        if let Ok(key) = russh::keys::decode_secret_key(&text, Some(pass)) {
            return Ok(key);
        }
    }

    let file_name = std::path::Path::new(key_path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| key_path.to_string());

    for attempt in 0..KEY_PASSPHRASE_ATTEMPTS {
        let prompt = if attempt == 0 {
            format!("Passphrase for key '{file_name}':")
        } else {
            format!("Wrong passphrase. Passphrase for key '{file_name}':")
        };
        let answers =
            ask_frontend(app, tab_id, kbd_state, vec![KbdPrompt { prompt, echo: false }], label)
                .await?;
        let pass = answers.into_iter().next().unwrap_or_default();
        if pass.is_empty() {
            anyhow::bail!("Key passphrase not entered");
        }
        if let Ok(key) = russh::keys::decode_secret_key(&text, Some(&pass)) {
            return Ok(key);
        }
    }
    anyhow::bail!("Wrong passphrase for key {file_name}")
}

#[derive(Serialize, Clone)]
struct KbdPrompt {
    prompt: String,
    echo: bool,
}

/// Shows prompts in the tab's credential UI and waits for the answers.
async fn ask_frontend(
    app: &AppHandle,
    tab_id: &str,
    kbd_state: &Arc<Mutex<HashMap<String, oneshot::Sender<Vec<String>>>>>,
    mut prompts: Vec<KbdPrompt>,
    label: Option<&str>,
) -> anyhow::Result<Vec<String>> {
    #[derive(Serialize, Clone)]
    struct KbdPayload {
        prompts: Vec<KbdPrompt>,
    }

    if let Some(label) = label {
        for p in &mut prompts {
            p.prompt = format!("[{label}] {}", p.prompt);
        }
    }

    let (tx, rx) = oneshot::channel::<Vec<String>>();
    kbd_state.lock().await.insert(tab_id.to_string(), tx);
    app.emit(&format!("ssh_keyboard_{}", tab_id), KbdPayload { prompts })?;
    rx.await.map_err(|_| anyhow::anyhow!("Authentication cancelled"))
}

async fn kbd_with_frontend(
    handle: &mut Handle<ClientHandler>,
    username: &str,
    app: &AppHandle,
    tab_id: &str,
    kbd_state: &Arc<Mutex<HashMap<String, oneshot::Sender<Vec<String>>>>>,
    label: Option<&str>,
) -> anyhow::Result<bool> {
    let mut asked = false;
    let mut resp = handle.authenticate_keyboard_interactive_start(username, None).await?;
    loop {
        match resp {
            KeyboardInteractiveAuthResponse::Success => return Ok(true),
            // Refused before asking anything: the method isn't really available
            KeyboardInteractiveAuthResponse::Failure { .. } if !asked => return Ok(false),
            KeyboardInteractiveAuthResponse::Failure { .. } => {
                anyhow::bail!("Authentication failed")
            }
            // OpenSSH with PAM ends a successful exchange with a request that has no
            // prompts. It needs an empty reply, not a dialog with nothing to fill in
            KeyboardInteractiveAuthResponse::InfoRequest { ref prompts, .. } if prompts.is_empty() => {
                resp = handle.authenticate_keyboard_interactive_respond(Vec::new()).await?;
            }
            KeyboardInteractiveAuthResponse::InfoRequest { ref prompts, .. } => {
                asked = true;
                let prompts = prompts
                    .iter()
                    .map(|p| KbdPrompt { prompt: p.prompt.clone(), echo: p.echo })
                    .collect();
                let answers = ask_frontend(app, tab_id, kbd_state, prompts, label).await?;
                resp = handle.authenticate_keyboard_interactive_respond(answers).await?;
            }
        }
    }
}

// ─── RDP Commands ─────────────────────────────────────────────────────────────

#[tauri::command]
async fn rdp_connect(
    app: AppHandle,
    tab_id: String,
    config: RdpConfig,
    rdp_state: State<'_, RdpState>,
) -> Result<String, String> {
    if let Some(proc) = rdp_state.0.lock().await.remove(&tab_id) {
        let _ = proc.kill_tx.send(()).await;
    }

    let (kill_tx, kill_rx) = mpsc::channel::<()>(1);
    rdp_state.0.lock().await.insert(tab_id.clone(), RdpProc { kill_tx });

    let app2 = app.clone();
    let tab_id2 = tab_id.clone();
    let state2 = rdp_state.0.clone();
    let cfg = config.clone();

    tokio::spawn(async move {
        launch_rdp(app2, tab_id2, cfg, kill_rx, state2).await;
    });

    Ok("launched".to_string())
}

async fn launch_rdp(
    app: AppHandle,
    tab_id: String,
    config: RdpConfig,
    mut kill_rx: mpsc::Receiver<()>,
    rdp_state: Arc<Mutex<HashMap<String, RdpProc>>>,
) {
    #[cfg(windows)]
    let spawn_result = launch_rdp_windows(&tab_id, &config).await;
    #[cfg(not(windows))]
    let spawn_result = launch_rdp_xfreerdp(&config).await;

    let mut child = match spawn_result {
        Ok(c) => c,
        Err(e) => {
            let _ = app.emit(&format!("rdp_error_{}", tab_id), e);
            rdp_state.lock().await.remove(&tab_id);
            return;
        }
    };

    let _ = app.emit(&format!("rdp_launched_{}", tab_id), ());

    tokio::select! {
        status = child.wait() => {
            match status {
                Ok(s) => {
                    let _ = app.emit(&format!("rdp_closed_{}", tab_id), s.code().unwrap_or(-1));
                }
                Err(e) => {
                    let _ = app.emit(&format!("rdp_error_{}", tab_id), e.to_string());
                }
            }
        }
        _ = kill_rx.recv() => {
            let _ = child.kill().await;
            let _ = app.emit(&format!("rdp_closed_{}", tab_id), 0i32);
        }
    }

    rdp_state.lock().await.remove(&tab_id);

    let rdp_path = std::env::temp_dir().join(format!("parsec_{}.rdp", tab_id));
    let _ = std::fs::remove_file(&rdp_path);

    #[cfg(windows)]
    {
        if config.password.is_some() {
            cmdkey_delete(&config.host);
        }
        if config.gateway_password.is_some() {
            if let Some(ref gw) = config.gateway_host {
                cmdkey_delete(gw);
            }
        }
    }
}

#[cfg(windows)]
async fn launch_rdp_windows(
    tab_id: &str,
    config: &RdpConfig,
) -> Result<tokio::process::Child, String> {
    let host = &config.host;

    if let (Some(ref user), Some(ref pass)) = (&config.username, &config.password) {
        cmdkey_store(host, user, pass).await;
    }
    if let (Some(ref gw), Some(ref user), Some(ref pass)) =
        (&config.gateway_host, &config.gateway_username, &config.gateway_password)
    {
        cmdkey_store(gw, user, pass).await;
    }

    let rdp_content = build_rdp_file(config);
    let rdp_path = std::env::temp_dir().join(format!("parsec_{}.rdp", tab_id));
    std::fs::write(&rdp_path, rdp_content).map_err(|e| e.to_string())?;

    let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    let mstsc =
        std::path::Path::new(&system_root).join("System32").join("mstsc.exe");

    tokio::process::Command::new(mstsc)
        .arg(&rdp_path)
        .spawn()
        .map_err(|e| e.to_string())
}

#[cfg(not(windows))]
async fn launch_rdp_xfreerdp(config: &RdpConfig) -> Result<tokio::process::Child, String> {
    let mut args = vec![format!("/v:{}:{}", config.host, config.port.unwrap_or(3389))];

    if config.full_screen.unwrap_or(false) {
        args.push("/f".to_string());
    } else {
        args.push(format!("/size:{}x{}", config.width.unwrap_or(1280), config.height.unwrap_or(800)));
    }
    args.push(format!("/bpp:{}", config.color_depth.unwrap_or(32)));
    args.push("/cert:ignore".to_string());

    if let Some(ref u) = config.username { args.push(format!("/u:{}", u)); }
    if let Some(ref p) = config.password { args.push(format!("/p:{}", p)); }
    if let Some(ref d) = config.domain { args.push(format!("/d:{}", d)); }
    if config.admin_session.unwrap_or(false) { args.push("/admin".to_string()); }

    if config.redirect_clipboard.unwrap_or(true) { args.push("+clipboard".to_string()); }
    if config.redirect_drives.unwrap_or(false) { args.push("/drive:home,.".to_string()); }
    if config.redirect_printers.unwrap_or(false) { args.push("/printer".to_string()); }
    if config.redirect_audio.unwrap_or(false) { args.push("/sound".to_string()); } else { args.push("/sound:sys:off".to_string()); }

    if let Some(ref gw) = config.gateway_host {
        args.push("/gt:rdp".to_string());
        args.push(format!("/g:{}:{}", gw, config.gateway_port.unwrap_or(443)));
        if let Some(ref gu) = config.gateway_username { args.push(format!("/gu:{}", gu)); }
        if let Some(ref gp) = config.gateway_password { args.push(format!("/gp:{}", gp)); }
    }

    tokio::process::Command::new("xfreerdp")
        .args(&args)
        .spawn()
        .map_err(|e| format!("xfreerdp not found: {e}"))
}

fn build_rdp_file(config: &RdpConfig) -> String {
    let port = config.port.unwrap_or(3389);
    let full_screen = config.full_screen.unwrap_or(false);

    let mut lines = vec![
        format!("full address:s:{}:{}", config.host, port),
        format!("screen mode id:i:{}", if full_screen { 2 } else { 1 }),
        format!("desktopwidth:i:{}", config.width.unwrap_or(1280)),
        format!("desktopheight:i:{}", config.height.unwrap_or(800)),
        format!("session bpp:i:{}", config.color_depth.unwrap_or(32)),
        "compression:i:1".into(),
        format!("authentication level:i:{}", if config.ignore_certificate.unwrap_or(false) { 0 } else { 2 }),
        "negotiate security layer:i:1".into(),
        format!("redirectclipboard:i:{}", if config.redirect_clipboard.unwrap_or(true) { 1 } else { 0 }),
        format!("redirectdrives:i:{}", if config.redirect_drives.unwrap_or(false) { 1 } else { 0 }),
        format!("redirectprinters:i:{}", if config.redirect_printers.unwrap_or(false) { 1 } else { 0 }),
        format!("audiomode:i:{}", if config.redirect_audio.unwrap_or(false) { 0 } else { 2 }),
        format!("administrative session:i:{}", if config.admin_session.unwrap_or(false) { 1 } else { 0 }),
        "autoreconnection enabled:i:1".into(),
    ];
    if let Some(ref u) = config.username { lines.push(format!("username:s:{}", u)); }
    if let Some(ref d) = config.domain { if !d.is_empty() { lines.push(format!("domain:s:{}", d)); } }
    if let Some(ref gw) = config.gateway_host {
        lines.push("gatewayusagemethod:i:1".into());
        lines.push(format!("gatewayhostname:s:{}:{}", gw, config.gateway_port.unwrap_or(443)));
        lines.push("gatewayprofileusagemethod:i:1".into());
        lines.push("gatewaycredentialssource:i:0".into());
    } else {
        lines.push("gatewayusagemethod:i:0".into());
    }
    lines.push("prompt for credentials:i:0".into());
    lines.join("\r\n")
}

#[cfg(windows)]
async fn cmdkey_store(host: &str, username: &str, password: &str) {
    let target = format!("TERMSRV/{}", host);
    let _ = tokio::process::Command::new("cmdkey.exe")
        .args([
            format!("/generic:{}", target),
            format!("/user:{}", username),
            format!("/pass:{}", password),
        ])
        .output()
        .await;
}

#[cfg(windows)]
fn cmdkey_delete(host: &str) {
    let _ = std::process::Command::new("cmdkey.exe")
        .arg(format!("/delete:TERMSRV/{}", host))
        .output();
}

#[tauri::command]
async fn rdp_disconnect(tab_id: String, rdp_state: State<'_, RdpState>) -> Result<(), String> {
    if let Some(proc) = rdp_state.0.lock().await.remove(&tab_id) {
        let _ = proc.kill_tx.send(()).await;
    }
    Ok(())
}

// ─── SFTP helpers ─────────────────────────────────────────────────────────────

async fn get_sftp(
    sftp_state: &State<'_, SftpState>,
    tab_id: &str,
) -> Result<Arc<SftpSession>, String> {
    sftp_state
        .0
        .lock()
        .await
        .get(tab_id)
        .map(|c| c.sftp.clone())
        .ok_or_else(|| "SFTP session not found".to_string())
}

// ─── SFTP Commands ────────────────────────────────────────────────────────────

#[tauri::command]
async fn sftp_connect(
    app: AppHandle,
    tab_id: String,
    config: SshConfig,
    sftp_state: State<'_, SftpState>,
    kbd_state: State<'_, KbdState>,
    hostkey_state: State<'_, HostKeyState>,
) -> Result<String, String> {
    sftp_state.0.lock().await.remove(&tab_id);

    let SshLink { handle, jump, .. } = open_ssh(&app, &tab_id, &config, &kbd_state.0, &hostkey_state)
        .await
        .map_err(|e| e.to_string())?;

    let channel = handle.channel_open_session().await.map_err(|e| e.to_string())?;
    channel.request_subsystem(true, "sftp").await.map_err(|e| e.to_string())?;
    let sftp = SftpSession::new(channel.into_stream()).await.map_err(|e| e.to_string())?;

    sftp_state.0.lock().await.insert(
        tab_id,
        SftpConn { sftp: Arc::new(sftp), handle: Arc::new(handle), _jump: jump },
    );

    Ok("connected".to_string())
}

#[tauri::command]
async fn sftp_home_dir(
    tab_id: String,
    sftp_state: State<'_, SftpState>,
) -> Result<String, String> {
    let sftp = get_sftp(&sftp_state, &tab_id).await?;
    sftp.canonicalize(".").await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn sftp_list_dir(
    tab_id: String,
    path: String,
    sftp_state: State<'_, SftpState>,
) -> Result<Vec<FileEntry>, String> {
    let sftp = get_sftp(&sftp_state, &tab_id).await?;
    let read_dir = sftp.read_dir(&path).await.map_err(|e| e.to_string())?;

    let mut result: Vec<FileEntry> = read_dir
        .map(|entry| {
            let meta = entry.metadata();
            FileEntry {
                name: entry.file_name(),
                path: entry.path(),
                is_dir: meta.is_dir(),
                is_symlink: meta.is_symlink(),
                size: meta.size.unwrap_or(0),
                modified: meta.mtime.map(|t| t as u64),
                permissions: meta.permissions,
            }
        })
        .collect();

    result.sort_by(|a, b| match b.is_dir.cmp(&a.is_dir) {
        std::cmp::Ordering::Equal => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        other => other,
    });

    Ok(result)
}

#[tauri::command]
async fn sftp_download(
    app: AppHandle,
    tab_id: String,
    remote_path: String,
    local_path: String,
    sftp_state: State<'_, SftpState>,
    cancel: State<'_, TransferCancel>,
) -> Result<(), String> {
    let sftp = get_sftp(&sftp_state, &tab_id).await?;
    cancel.reset(&tab_id);

    let meta = sftp.metadata(&remote_path).await.map_err(|e| e.to_string())?;
    let mut remote_file = sftp.open(&remote_path).await.map_err(|e| e.to_string())?;
    let mut local_file =
        tokio::fs::File::create(&local_path).await.map_err(|e| e.to_string())?;
    let mut progress = Progress::new(
        &app,
        format!("sftp_progress_{tab_id}"),
        file_name_of(&remote_path),
        "download",
        meta.size.unwrap_or(0),
    );
    let mut buf = vec![0u8; 65536];

    let result: Result<(), String> = async {
        loop {
            if cancel.is_cancelled(&tab_id) {
                return Err(CANCELLED.to_string());
            }
            let n = remote_file.read(&mut buf).await.map_err(|e| e.to_string())?;
            if n == 0 {
                return local_file.flush().await.map_err(|e| e.to_string());
            }
            local_file.write_all(&buf[..n]).await.map_err(|e| e.to_string())?;
            progress.add(n);
        }
    }
    .await;

    if result.is_err() {
        // Don't leave a truncated file behind
        drop(local_file);
        let _ = tokio::fs::remove_file(&local_path).await;
    }
    result
}

#[tauri::command]
async fn sftp_upload(
    app: AppHandle,
    tab_id: String,
    local_path: String,
    remote_path: String,
    sftp_state: State<'_, SftpState>,
    cancel: State<'_, TransferCancel>,
) -> Result<(), String> {
    let sftp = get_sftp(&sftp_state, &tab_id).await?;
    cancel.reset(&tab_id);

    let total = tokio::fs::metadata(&local_path).await.map_err(|e| e.to_string())?.len();
    let mut local_file = tokio::fs::File::open(&local_path).await.map_err(|e| e.to_string())?;
    let mut remote_file = sftp.create(&remote_path).await.map_err(|e| e.to_string())?;
    let mut progress = Progress::new(
        &app,
        format!("sftp_progress_{tab_id}"),
        file_name_of(&local_path),
        "upload",
        total,
    );
    let mut buf = vec![0u8; 65536];

    let result: Result<(), String> = async {
        loop {
            if cancel.is_cancelled(&tab_id) {
                return Err(CANCELLED.to_string());
            }
            let n = local_file.read(&mut buf).await.map_err(|e| e.to_string())?;
            if n == 0 {
                return Ok(());
            }
            remote_file.write_all(&buf[..n]).await.map_err(|e| e.to_string())?;
            progress.add(n);
        }
    }
    .await;

    let closed = remote_file.shutdown().await.map_err(|e| e.to_string());
    if result.is_err() {
        let _ = sftp.remove_file(&remote_path).await;
    }
    result.and(closed)
}

#[tauri::command]
async fn sftp_delete(
    tab_id: String,
    path: String,
    is_dir: bool,
    sftp_state: State<'_, SftpState>,
) -> Result<(), String> {
    let sftp = get_sftp(&sftp_state, &tab_id).await?;
    if is_dir {
        refuse_root_delete(&path)?;
        sftp_remove_tree(&sftp, path).await
    } else {
        sftp.remove_file(&path).await.map_err(|e| e.to_string())
    }
}

/// Guards recursive deletes against wiping a filesystem root by mistake.
fn refuse_root_delete(path: &str) -> Result<(), String> {
    if path.trim_end_matches('/').is_empty() || path.trim() == "." {
        return Err(format!("Refusing to delete '{path}'"));
    }
    Ok(())
}

/// Deletes a remote directory with all of its contents. Symlinks are removed,
/// never followed.
fn sftp_remove_tree<'a>(
    sftp: &'a SftpSession,
    path: String,
) -> Pin<Box<dyn Future<Output = Result<(), String>> + Send + 'a>> {
    Box::pin(async move {
        let entries = sftp
            .read_dir(&path)
            .await
            .map_err(|e| format!("{path}: {e}"))?;
        for entry in entries {
            let child = format!("{}/{}", path.trim_end_matches('/'), entry.file_name());
            let meta = entry.metadata();
            if meta.is_dir() && !meta.is_symlink() {
                sftp_remove_tree(sftp, child).await?;
            } else {
                sftp.remove_file(&child)
                    .await
                    .map_err(|e| format!("{child}: {e}"))?;
            }
        }
        sftp.remove_dir(&path).await.map_err(|e| format!("{path}: {e}"))
    })
}

#[tauri::command]
async fn sftp_rename(
    tab_id: String,
    from_path: String,
    to_path: String,
    sftp_state: State<'_, SftpState>,
) -> Result<(), String> {
    let sftp = get_sftp(&sftp_state, &tab_id).await?;
    sftp.rename(&from_path, &to_path).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn sftp_mkdir(
    tab_id: String,
    path: String,
    sftp_state: State<'_, SftpState>,
) -> Result<(), String> {
    let sftp = get_sftp(&sftp_state, &tab_id).await?;
    sftp.create_dir(&path).await.map_err(|e| e.to_string())
}

/// Sets the permission bits (e.g. 0o644) of each path; the file type bits are left alone.
#[tauri::command]
async fn sftp_chmod(
    tab_id: String,
    paths: Vec<String>,
    mode: u32,
    sftp_state: State<'_, SftpState>,
) -> Result<(), String> {
    let sftp = get_sftp(&sftp_state, &tab_id).await?;
    for path in paths {
        let attrs = russh_sftp::protocol::FileAttributes { permissions: Some(mode & 0o7777), ..russh_sftp::protocol::FileAttributes::empty() };
        sftp.set_metadata(path.as_str(), attrs).await.map_err(|e| format!("{path}: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn sftp_disconnect(
    tab_id: String,
    sftp_state: State<'_, SftpState>,
) -> Result<(), String> {
    sftp_state.0.lock().await.remove(&tab_id);
    Ok(())
}

// ─── Local filesystem Commands ────────────────────────────────────────────────

#[tauri::command]
async fn local_list_dir(path: String) -> Result<Vec<FileEntry>, String> {
    let dir_path = std::path::Path::new(&path);
    let mut entries = vec![];

    if let Some(parent) = dir_path.parent() {
        if parent != dir_path {
            entries.push(FileEntry {
                name: "..".to_string(),
                path: parent.to_string_lossy().to_string(),
                is_dir: true,
                is_symlink: false,
                size: 0,
                modified: None,
                permissions: None,
            });
        }
    }

    let read_dir = std::fs::read_dir(dir_path).map_err(|e| e.to_string())?;
    for item in read_dir {
        let item = item.map_err(|e| e.to_string())?;
        let meta = item.metadata().map_err(|e| e.to_string())?;
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs());
        entries.push(FileEntry {
            name: item.file_name().to_string_lossy().to_string(),
            path: item.path().to_string_lossy().to_string(),
            is_dir: meta.is_dir(),
            is_symlink: meta.file_type().is_symlink(),
            size: meta.len(),
            modified,
            permissions: None,
        });
    }

    entries.sort_by(|a, b| {
        if a.name == ".." {
            return std::cmp::Ordering::Less;
        }
        if b.name == ".." {
            return std::cmp::Ordering::Greater;
        }
        match b.is_dir.cmp(&a.is_dir) {
            std::cmp::Ordering::Equal => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
            other => other,
        }
    });

    Ok(entries)
}

#[tauri::command]
fn local_home_dir() -> Result<String, String> {
    #[cfg(windows)]
    let home = std::env::var("USERPROFILE");
    #[cfg(not(windows))]
    let home = std::env::var("HOME");
    home.map_err(|_| "Cannot determine home directory".to_string())
}

#[tauri::command]
async fn local_mkdir(path: String) -> Result<(), String> {
    std::fs::create_dir(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn local_delete_file(path: String) -> Result<(), String> {
    std::fs::remove_file(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn local_delete_dir(path: String) -> Result<(), String> {
    std::fs::remove_dir_all(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn local_rename(from_path: String, to_path: String) -> Result<(), String> {
    std::fs::rename(&from_path, &to_path).map_err(|e| e.to_string())
}

// ─── FTP helpers ──────────────────────────────────────────────────────────────

fn parse_ftp_entry(line: &str, parent_path: &str) -> Option<FileEntry> {
    let line = line.trim();
    if line.is_empty() { return None; }

    let mut tokens = line.split_whitespace();
    let perms = tokens.next()?;

    // Accept Unix-style modes (d/-/l/b/c/p/s); skip "total N" and unknown lines
    if !perms.starts_with(|c: char| matches!(c, 'd' | '-' | 'l' | 'b' | 'c' | 'p' | 's')) {
        return None;
    }

    // skip: links, user, group
    tokens.next()?; tokens.next()?; tokens.next()?;
    let size_str = tokens.next()?;
    // skip: month, day, time-or-year
    tokens.next()?; tokens.next()?; tokens.next()?;

    let remaining: Vec<&str> = tokens.collect();
    if remaining.is_empty() { return None; }
    let raw_name = remaining.join(" ");
    if raw_name == "." || raw_name == ".." { return None; }

    let is_dir     = perms.starts_with('d');
    let is_symlink = perms.starts_with('l');
    let size       = size_str.parse::<u64>().unwrap_or(0);

    // Strip "-> target" from symlink names
    let name = if is_symlink {
        raw_name.splitn(2, " -> ").next().unwrap_or(&raw_name).to_string()
    } else {
        raw_name
    };

    let base = parent_path.trim_end_matches('/');
    let path = format!("{}/{}", base, name);

    Some(FileEntry { name, path, is_dir, is_symlink, size, modified: None, permissions: None })
}

/// Sorts a listing so that folders go first and the ".." entry stays on top.
/// An empty listing is valid — a fresh Switch server has nothing to show in its
/// virtual root — so this must not index entry 0 unconditionally.
fn sort_ftp_entries(entries: &mut [FileEntry]) {
    let skip = usize::from(entries.first().is_some_and(|e| e.name == ".."));
    entries[skip..].sort_by(|a, b| match b.is_dir.cmp(&a.is_dir) {
        std::cmp::Ordering::Equal => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        other => other,
    });
}

/// Changes the working directory. Some Switch servers (dbi, and ftpsrv behind
/// Sphaira) answer CWD with "200 Command okay" instead of the 250 that RFC 959
/// asks for; suppaftp only accepts 250, so a successful CWD looked like a
/// failed one and uploads died before they started. The reply is read either
/// way, so no command is left pending.
fn ftp_cwd(ftp: &mut NativeTlsFtpStream, dir: &str) -> Result<(), String> {
    match ftp.cwd(dir) {
        Ok(()) => Ok(()),
        Err(suppaftp::FtpError::UnexpectedResponse(resp))
            if resp.status == suppaftp::Status::CommandOk => Ok(()),
        Err(e) => Err(format!("Can't open folder {dir}: {e}")),
    }
}

/// Deletes a remote FTP directory with all of its contents (blocking).
/// Relies on the Unix-style LIST parser; symlinks are removed, never followed.
fn ftp_remove_tree(ftp: &mut NativeTlsFtpStream, path: &str) -> Result<(), String> {
    let lines = ftp.list(Some(path)).map_err(|e| format!("{path}: {e}"))?;
    for entry in lines.iter().filter_map(|l| parse_ftp_entry(l, path)) {
        if entry.is_dir && !entry.is_symlink {
            ftp_remove_tree(ftp, &entry.path)?;
        } else {
            ftp.rm(&entry.path).map_err(|e| format!("{}: {e}", entry.path))?;
        }
    }
    ftp.rmdir(path).map_err(|e| format!("{path}: {e}"))
}

async fn take_ftp(ftp_state: &State<'_, FtpState>, tab_id: &str) -> Result<FtpConn, String> {
    ftp_state
        .0
        .lock()
        .await
        .remove(tab_id)
        .ok_or_else(|| "FTP session not found".to_string())
}

// ─── FTP Commands ─────────────────────────────────────────────────────────────

#[tauri::command]
async fn ftp_connect(
    tab_id: String,
    config: FtpConfig,
    ftp_state: State<'_, FtpState>,
) -> Result<String, String> {
    let _guard = ftp_state.acquire(&tab_id).await;
    // Disconnect previous connection for this tab if any
    if let Some(old) = ftp_state.0.lock().await.remove(&tab_id) {
        tokio::task::spawn_blocking(move || {
            let FtpConn { mut inner } = old;
            let _ = inner.quit();
        });
    }

    let addr = format!("{}:{}", config.host, config.port);

    let (username, password) = match config.username.as_deref() {
        None | Some("") | Some("anonymous") => {
            ("anonymous".to_string(), "parsec@example.com".to_string())
        }
        Some(u) => (u.to_string(), config.password.clone().unwrap_or_default()),
    };

    let host = config.host.clone();
    let (tls, accept_invalid_certs) = (config.tls, config.accept_invalid_certs);

    let conn = tokio::task::spawn_blocking(move || -> Result<FtpConn, String> {
        let mut ftp = NativeTlsFtpStream::connect(&addr).map_err(|e| e.to_string())?;
        if tls {
            let connector = native_tls::TlsConnector::builder()
                .danger_accept_invalid_certs(accept_invalid_certs)
                .build()
                .map_err(|e| e.to_string())?;
            ftp = ftp
                .into_secure(NativeTlsConnector::from(connector), &host)
                .map_err(|e| format!("TLS negotiation failed: {e}"))?;
        }
        ftp.login(&username, &password).map_err(|e| e.to_string())?;
        // FTP starts in ASCII mode, which servers may apply line-ending conversion
        // to (corrupting binaries) or refuse binary uploads in. Clients like
        // FileZilla always switch to binary; a server without TYPE support is
        // byte-exact anyway, so a failure here is not fatal.
        let _ = ftp.transfer_type(suppaftp::types::FileType::Binary);
        Ok(FtpConn { inner: ftp })
    })
    .await
    .map_err(|e| e.to_string())??;

    ftp_state.0.lock().await.insert(tab_id, conn);
    Ok("connected".to_string())
}

#[tauri::command]
async fn ftp_disconnect(tab_id: String, ftp_state: State<'_, FtpState>) -> Result<(), String> {
    let _guard = ftp_state.acquire(&tab_id).await;
    if let Some(conn) = ftp_state.0.lock().await.remove(&tab_id) {
        tokio::task::spawn_blocking(move || {
            let FtpConn { mut inner } = conn;
            let _ = inner.quit();
        });
    }
    Ok(())
}

#[tauri::command]
async fn ftp_home_dir(
    tab_id: String,
    ftp_state: State<'_, FtpState>,
) -> Result<String, String> {
    let _guard = ftp_state.acquire(&tab_id).await;
    let conn = take_ftp(&ftp_state, &tab_id).await?;

    let (result, conn) = tokio::task::spawn_blocking(move || {
        let FtpConn { mut inner } = conn;
        let r = inner.pwd().map_err(|e| e.to_string())
            .map(|p| p.trim_matches('"').to_string());
        (r, FtpConn { inner })
    })
    .await
    .map_err(|e| e.to_string())?;

    ftp_state.0.lock().await.insert(tab_id, conn);
    result
}

#[tauri::command]
async fn ftp_list_dir(
    tab_id: String,
    path: String,
    ftp_state: State<'_, FtpState>,
) -> Result<Vec<FileEntry>, String> {
    let _guard = ftp_state.acquire(&tab_id).await;
    let conn = take_ftp(&ftp_state, &tab_id).await?;

    let (result, conn) = tokio::task::spawn_blocking(move || {
        let FtpConn { mut inner } = conn;
        let r: Result<Vec<FileEntry>, String> = (|| {
            let lines = inner.list(Some(&path)).map_err(|e| e.to_string())?;
            let mut entries: Vec<FileEntry> =
                lines.iter().filter_map(|l| parse_ftp_entry(l, &path)).collect();

            // Add ".." unless we're at root
            let trimmed = path.trim_end_matches('/');
            if !trimmed.is_empty() {
                let parent = trimmed.rfind('/').map(|i| {
                    let p = &trimmed[..i];
                    if p.is_empty() { "/" } else { p }
                }).unwrap_or("/");
                entries.insert(0, FileEntry {
                    name: "..".to_string(),
                    path: parent.to_string(),
                    is_dir: true,
                    is_symlink: false,
                    size: 0,
                    modified: None,
                    permissions: None,
                });
            }

            sort_ftp_entries(&mut entries);
            Ok(entries)
        })();
        (r, FtpConn { inner })
    })
    .await
    .map_err(|e| e.to_string())?;

    ftp_state.0.lock().await.insert(tab_id, conn);
    result
}

#[tauri::command]
async fn ftp_download(
    app: AppHandle,
    tab_id: String,
    remote_path: String,
    local_path: String,
    ftp_state: State<'_, FtpState>,
    cancel: State<'_, TransferCancel>,
) -> Result<(), String> {
    let _guard = ftp_state.acquire(&tab_id).await;
    let conn = take_ftp(&ftp_state, &tab_id).await?;
    cancel.reset(&tab_id);
    let cancel = cancel.inner().clone();
    let tab = tab_id.clone();

    let (result, conn) = tokio::task::spawn_blocking(move || {
        let FtpConn { mut inner } = conn;
        let r: Result<(), String> = (|| {
            let total = inner.size(&remote_path).map(|s| s as u64).unwrap_or(0);
            let mut progress = Progress::new(
                &app,
                format!("ftp_progress_{tab}"),
                file_name_of(&remote_path),
                "download",
                total,
            );
            let mut stream = inner.retr_as_stream(&remote_path).map_err(|e| e.to_string())?;
            let mut local_file = std::fs::File::create(&local_path).map_err(|e| e.to_string())?;
            let mut buf = [0u8; 65536];
            let copied: Result<(), String> = loop {
                if cancel.is_cancelled(&tab) {
                    break Err(CANCELLED.to_string());
                }
                match stream.read(&mut buf) {
                    Ok(0) => break Ok(()),
                    Ok(n) => {
                        if let Err(e) = std::io::Write::write_all(&mut local_file, &buf[..n]) {
                            break Err(e.to_string());
                        }
                        progress.add(n);
                    }
                    Err(e) => break Err(e.to_string()),
                }
            };
            match copied {
                Ok(()) => inner.finalize_retr_stream(stream).map_err(|e| e.to_string()),
                Err(e) => {
                    // ABOR keeps the control connection in sync for the next command
                    let _ = inner.abort(stream);
                    drop(local_file);
                    let _ = std::fs::remove_file(&local_path);
                    Err(e)
                }
            }
        })();
        (r, FtpConn { inner })
    })
    .await
    .map_err(|e| e.to_string())?;

    ftp_state.0.lock().await.insert(tab_id, conn);
    result
}

#[tauri::command]
async fn ftp_upload(
    app: AppHandle,
    tab_id: String,
    local_path: String,
    remote_path: String,
    ftp_state: State<'_, FtpState>,
    cancel: State<'_, TransferCancel>,
) -> Result<(), String> {
    let _guard = ftp_state.acquire(&tab_id).await;
    let conn = take_ftp(&ftp_state, &tab_id).await?;
    cancel.reset(&tab_id);
    let cancel = cancel.inner().clone();
    let tab = tab_id.clone();

    let (result, conn) = tokio::task::spawn_blocking(move || {
        let FtpConn { mut inner } = conn;
        let r: Result<(), String> = (|| {
            let total = std::fs::metadata(&local_path).map_err(|e| e.to_string())?.len();
            let mut file = std::fs::File::open(&local_path).map_err(|e| e.to_string())?;
            let mut progress = Progress::new(
                &app,
                format!("ftp_progress_{tab}"),
                file_name_of(&local_path),
                "upload",
                total,
            );
            // Like FileZilla: CWD into the folder, then STOR a bare file name.
            // Virtual folders of embedded servers (e.g. "/install:" on a
            // Switch) may not accept an absolute path in STOR.
            let (dir, name) = match remote_path.rfind('/') {
                Some(0) => ("/", &remote_path[1..]),
                Some(i) => (&remote_path[..i], &remote_path[i + 1..]),
                None => ("", remote_path.as_str()),
            };
            if !dir.is_empty() {
                ftp_cwd(&mut inner, dir)?;
            }
            let mut stream = inner
                .put_with_stream(name)
                .map_err(|e| format!("Server refused the upload of {name}: {e}"))?;
            let mut buf = [0u8; 65536];
            let copied: Result<(), String> = loop {
                if cancel.is_cancelled(&tab) {
                    break Err(CANCELLED.to_string());
                }
                match file.read(&mut buf) {
                    Ok(0) => break Ok(()),
                    Ok(n) => {
                        if let Err(e) = std::io::Write::write_all(&mut stream, &buf[..n]) {
                            break Err(e.to_string());
                        }
                        progress.add(n);
                    }
                    Err(e) => break Err(e.to_string()),
                }
            };
            // Closing the data connection ends the STOR either way
            let finalized = inner.finalize_put_stream(stream).map_err(|e| e.to_string());
            if copied.is_err() {
                let _ = inner.rm(name); // partial upload, relative to the CWD above
            }
            copied.and(finalized)
        })();
        (r, FtpConn { inner })
    })
    .await
    .map_err(|e| e.to_string())?;

    ftp_state.0.lock().await.insert(tab_id, conn);
    result
}

/// Cancels the transfer running in this tab (the frontend stops its queue).
#[tauri::command]
async fn transfer_cancel(tab_id: String, cancel: State<'_, TransferCancel>) -> Result<(), String> {
    cancel.0.lock().unwrap_or_else(|e| e.into_inner()).insert(tab_id);
    Ok(())
}

/// Closes every connection. Called when the UI (re)starts: after a webview reload
/// the old tabs are gone, but their connections would otherwise keep running and
/// keep holding forwarded ports.
#[tauri::command]
async fn connections_reset(
    ssh_state: State<'_, SshState>,
    sftp_state: State<'_, SftpState>,
    ftp_state: State<'_, FtpState>,
    term_state: State<'_, TermState>,
    rdp_sessions: State<'_, rdp::RdpSessions>,
    vnc_sessions: State<'_, vnc::VncSessions>,
) -> Result<(), String> {
    for (_, conn) in ssh_state.0.lock().await.drain() {
        let _ = conn.cmd_tx.send(SshCmd::Disconnect).await;
    }
    sftp_state.0.lock().await.clear();
    let ftp: Vec<FtpConn> = ftp_state.0.lock().await.drain().map(|(_, c)| c).collect();
    tokio::task::spawn_blocking(move || {
        for FtpConn { mut inner } in ftp {
            let _ = inner.quit();
        }
    });
    term::disconnect_all(&term_state).await;
    rdp::close_all(&rdp_sessions).await;
    vnc::close_all(&vnc_sessions).await;
    Ok(())
}

#[tauri::command]
async fn ftp_delete(
    tab_id: String,
    path: String,
    is_dir: bool,
    ftp_state: State<'_, FtpState>,
) -> Result<(), String> {
    if is_dir {
        refuse_root_delete(&path)?;
    }
    let _guard = ftp_state.acquire(&tab_id).await;
    let conn = take_ftp(&ftp_state, &tab_id).await?;

    let (result, conn) = tokio::task::spawn_blocking(move || {
        let FtpConn { mut inner } = conn;
        let r = if is_dir {
            ftp_remove_tree(&mut inner, &path)
        } else {
            inner.rm(&path).map_err(|e| e.to_string())
        };
        (r, FtpConn { inner })
    })
    .await
    .map_err(|e| e.to_string())?;

    ftp_state.0.lock().await.insert(tab_id, conn);
    result
}

#[tauri::command]
async fn ftp_rename(
    tab_id: String,
    from_path: String,
    to_path: String,
    ftp_state: State<'_, FtpState>,
) -> Result<(), String> {
    let _guard = ftp_state.acquire(&tab_id).await;
    let conn = take_ftp(&ftp_state, &tab_id).await?;

    let (result, conn) = tokio::task::spawn_blocking(move || {
        let FtpConn { mut inner } = conn;
        let r = inner.rename(&from_path, &to_path).map_err(|e| e.to_string());
        (r, FtpConn { inner })
    })
    .await
    .map_err(|e| e.to_string())?;

    ftp_state.0.lock().await.insert(tab_id, conn);
    result
}

#[tauri::command]
async fn ftp_mkdir(
    tab_id: String,
    path: String,
    ftp_state: State<'_, FtpState>,
) -> Result<(), String> {
    let _guard = ftp_state.acquire(&tab_id).await;
    let conn = take_ftp(&ftp_state, &tab_id).await?;

    let (result, conn) = tokio::task::spawn_blocking(move || {
        let FtpConn { mut inner } = conn;
        let r = inner.mkdir(&path).map(|_| ()).map_err(|e| e.to_string());
        (r, FtpConn { inner })
    })
    .await
    .map_err(|e| e.to_string())?;

    ftp_state.0.lock().await.insert(tab_id, conn);
    result
}

// ─── Session persistence ──────────────────────────────────────────────────────

fn sessions_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("sessions.json"))
}

fn write_json_file(path: &std::path::Path, data: &serde_json::Value) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, serde_json::to_string_pretty(data).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

/// Loads sessions.json and fills passwords from the OS credential store.
/// Plaintext passwords from older versions are migrated to the store on the fly.
#[tauri::command]
async fn sessions_load(
    app: AppHandle,
    secret_cache: State<'_, SecretCache>,
) -> Result<Option<serde_json::Value>, String> {
    let path = sessions_path(&app)?;
    let cache = secret_cache.inner().clone();

    tokio::task::spawn_blocking(move || {
        let text = match std::fs::read_to_string(&path) {
            Ok(s) => s,
            Err(_) => return Ok(None),
        };
        let mut data: serde_json::Value =
            serde_json::from_str(&text).map_err(|e| e.to_string())?;

        if secrets::inject(&mut data, &cache) {
            // Rewrite the file right away so plaintext passwords don't linger on disk
            let mut stripped = data.clone();
            secrets::extract(&mut stripped, &cache);
            write_json_file(&path, &stripped)?;
        }
        Ok(Some(data))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Saves sessions.json; passwords go to the OS credential store instead of the file.
#[tauri::command]
async fn sessions_save(
    app: AppHandle,
    data: serde_json::Value,
    secret_cache: State<'_, SecretCache>,
) -> Result<(), String> {
    let path = sessions_path(&app)?;
    let cache = secret_cache.inner().clone();

    tokio::task::spawn_blocking(move || {
        let mut data = data;
        secrets::extract(&mut data, &cache);
        write_json_file(&path, &data)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ─── Other user data (macros) ─────────────────────────────────────────────────

/// Plain JSON documents next to sessions.json. Only known names are accepted,
/// so the frontend can't read or write arbitrary files through this.
const USER_DATA_FILES: &[&str] = &["macros"];

fn user_data_path(app: &AppHandle, name: &str) -> Result<std::path::PathBuf, String> {
    if !USER_DATA_FILES.contains(&name) {
        return Err(format!("Unknown data file {name}"));
    }
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join(format!("{name}.json")))
}

#[tauri::command]
async fn user_data_load(app: AppHandle, name: String) -> Result<Option<serde_json::Value>, String> {
    let path = user_data_path(&app, &name)?;
    match std::fs::read_to_string(&path) {
        Ok(s) => serde_json::from_str(&s).map(Some).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
async fn user_data_save(app: AppHandle, name: String, data: serde_json::Value) -> Result<(), String> {
    write_json_file(&user_data_path(&app, &name)?, &data)
}

// ─── Session import / export files ────────────────────────────────────────────

const IMPORT_MAX_BYTES: u64 = 10 * 1024 * 1024;

/// Reads a user-picked import file as raw bytes: MobaXterm files are in the
/// ANSI code page, so text decoding is left to the frontend.
#[tauri::command]
async fn import_read_file(path: String) -> Result<tauri::ipc::Response, String> {
    let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > IMPORT_MAX_BYTES {
        return Err(format!("File is too large ({} MB)", size / 1024 / 1024));
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn export_write_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}

// ─── App entry point ──────────────────────────────────────────────────────────

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(SshState(Arc::new(Mutex::new(HashMap::new()))))
        .manage(KbdState(Arc::new(Mutex::new(HashMap::new()))))
        .manage(RdpState(Arc::new(Mutex::new(HashMap::new()))))
        .manage(SftpState(Arc::new(Mutex::new(HashMap::new()))))
        .manage(FtpState::default())
        .manage(HostKeyState(Arc::new(Mutex::new(HashMap::new()))))
        .manage(SecretCache::default())
        .manage(TermState::default())
        .manage(rdp::RdpSessions::default())
        .manage(vnc::VncSessions::default())
        .manage(TransferCancel::default())
        .manage(files::WatchState::default())
        .invoke_handler(tauri::generate_handler![
            ssh_connect,
            ssh_hostkey_response,
            ssh_ping,
            ssh_exec,
            term::telnet_connect,
            term::serial_list_ports,
            term::serial_connect,
            term::local_shells,
            term::local_connect,
            term::term_send_input,
            term::term_resize,
            term::term_disconnect,
            ssh_send_input,
            ssh_resize,
            ssh_disconnect,
            ssh_keyboard_response,
            rdp_connect,
            rdp_disconnect,
            rdp::rdp_open,
            rdp::rdp_input,
            rdp::rdp_close,
            vnc::vnc_open,
            vnc::vnc_input,
            vnc::vnc_close,
            rdp::rdp_clipboard_sync,
            backups::backups_list,
            backups::backup_save,
            backups::backup_read,
            sessions_load,
            sessions_save,
            import_read_file,
            user_data_load,
            user_data_save,
            export_write_file,
            transfer_cancel,
            connections_reset,
            sftp_connect,
            sftp_home_dir,
            sftp_list_dir,
            sftp_download,
            sftp_upload,
            sftp_delete,
            sftp_rename,
            sftp_mkdir,
            sftp_chmod,
            sftp_disconnect,
            local_list_dir,
            local_home_dir,
            local_mkdir,
            local_delete_file,
            local_delete_dir,
            local_rename,
            files::local_drives,
            document::read_remote_document,
            document::save_remote_document,
            files::local_walk,
            files::edit_temp_path,
            files::open_local,
            files::open_in_editor,
            files::watch_local_file,
            files::unwatch_local_file,
            files::terminal_cwd,
            files::log_default_dir,
            files::log_open,
            files::log_append,
            keys::ssh_keys_list,
            keys::ssh_keygen,
            keys::ssh_install_key,
            keys::local_identity,
            ftp_connect,
            ftp_disconnect,
            ftp_home_dir,
            ftp_list_dir,
            ftp_download,
            ftp_upload,
            ftp_delete,
            ftp_rename,
            ftp_mkdir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod ftp_tests {
    use super::{parse_ftp_entry, sort_ftp_entries, FtpState};

    #[tokio::test]
    async fn ftp_operations_are_serial_per_connection() {
        let state = FtpState::default();
        let first = state.acquire("a").await;
        let _other = state.acquire("b").await;
        let mut next = Box::pin(state.acquire("a"));
        assert!(tokio::time::timeout(std::time::Duration::from_millis(10), &mut next).await.is_err());
        drop(first);
        let _next = next.await;
    }

    #[test]
    fn empty_listing_is_not_a_crash() {
        // A fresh Switch server shows nothing in its virtual root; sorting an
        // empty listing used to slice `entries[1..]` and abort the whole app.
        let mut entries = vec![];
        sort_ftp_entries(&mut entries);
        assert!(entries.is_empty());
    }

    #[test]
    fn parent_entry_stays_on_top() {
        let mut entries: Vec<_> = ["drwxr-xr-x 1 Switch Switch 0 Jul 1 2025 save", "drwxr-xr-x 1 Switch Switch 0 Jul 1 2025 games"]
            .iter()
            .filter_map(|l| parse_ftp_entry(l, "/"))
            .collect();
        entries.insert(0, super::FileEntry {
            name: "..".to_string(),
            path: "/".to_string(),
            is_dir: true,
            is_symlink: false,
            size: 0,
            modified: None,
            permissions: None,
        });
        sort_ftp_entries(&mut entries);
        assert_eq!(entries[0].name, "..");
    }

    #[test]
    fn parses_switch_listing() {
        let entry = parse_ftp_entry("drwxr-xr-x 1 Switch Switch 0 Jul 1 2025 save", "/atmosphere").unwrap();
        assert!(entry.is_dir);
        assert_eq!(entry.name, "save");
        assert_eq!(entry.path, "/atmosphere/save");

        let file = parse_ftp_entry("-rw-r--r-- 1 Switch Switch 1234 Jan 2 12:34 some game.nsp", "/games").unwrap();
        assert!(!file.is_dir);
        assert_eq!(file.size, 1234);
        // A name with a space is joined back, not truncated to its first word.
        assert_eq!(file.name, "some game.nsp");
    }
}
