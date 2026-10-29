//! Built-in RDP client on IronRDP. The session runs here; screen updates go to
//! the webview canvas as binary messages over a Tauri channel, input comes back
//! through `rdp_input`.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use ironrdp_connector::connection_activation::ConnectionActivationState;
use ironrdp_connector::{ClientConnector, ConnectionResult, Credentials, DesktopSize};
use ironrdp_core::WriteBuf;
use ironrdp_graphics::image_processing::PixelFormat;
use ironrdp_input::{Database, MouseButton, MousePosition, Operation, Scancode, WheelRotations};
use ironrdp_pdu::geometry::InclusiveRectangle;
use ironrdp_pdu::rdp::capability_sets::{client_codecs_capabilities, MajorPlatformType, RailSupportLevel};
use ironrdp_pdu::rdp::client_info::{PerformanceFlags, TimezoneInfo};
use ironrdp_session::image::DecodedImage;
use ironrdp_session::{fast_path, ActiveStage, ActiveStageBuilder, ActiveStageOutput};
use ironrdp_tokio::reqwest::ReqwestNetworkClient;
use ironrdp_tokio::{single_sequence_step_read, split_tokio_framed, FramedWrite, TokioFramed};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot, Mutex};

use crate::rdp_clipboard::{self, NativeClipboard};
use ironrdp_cliprdr::backend::ClipboardMessage;
use ironrdp_cliprdr::CliprdrClient;

/// Open sessions by tab id: the sender drives the session task.
#[derive(Default)]
pub struct RdpSessions(Arc<Mutex<HashMap<String, mpsc::UnboundedSender<RdpCmd>>>>);

pub enum RdpCmd {
    Input(Vec<InputOp>),
    /// From the OS clipboard bridge
    Clipboard(ClipboardMessage),
    /// The view got focus — offer the local clipboard again
    ClipboardSync,
    Close,
}

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum InputOp {
    /// PS/2 set 1 scancode; 0xE0xx for extended keys
    Key { code: u16, down: bool },
    /// A character without a physical key (IME, password manager auto-type)
    Unicode { ch: char, down: bool },
    Move { x: u16, y: u16 },
    /// Web button numbering: 0 left, 1 middle, 2 right, 3 back, 4 forward
    Button { button: u8, down: bool },
    Wheel { vertical: bool, units: i16 },
    /// Focus left the view — let go of everything still held
    ReleaseAll,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RdpOpenConfig {
    host: String,
    port: u16,
    username: String,
    password: String,
    domain: Option<String>,
    width: u16,
    height: u16,
    #[serde(default)]
    color_depth: Option<u32>,
    #[serde(default)]
    ignore_certificate: bool,
    #[serde(default = "default_true")]
    redirect_clipboard: bool,
    /// Key fingerprint the user agreed to trust after a CERT_UNKNOWN/CERT_CHANGED answer
    #[serde(default)]
    trust_fingerprint: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Serialize)]
pub struct RdpReady {
    width: u16,
    height: u16,
}

// Message tags of the frame channel
const MSG_FRAME: u8 = 1;
const MSG_POINTER: u8 = 2;
const MSG_POINTER_DEFAULT: u8 = 3;
const MSG_POINTER_HIDDEN: u8 = 4;
const MSG_RESIZE: u8 = 5;

/// Screen updates are merged and sent at most this often
const FRAME_INTERVAL: Duration = Duration::from_millis(16);

trait AsyncReadWrite: AsyncRead + AsyncWrite {}
impl<T: AsyncRead + AsyncWrite> AsyncReadWrite for T {}
type UpgradedFramed = TokioFramed<Box<dyn AsyncReadWrite + Unpin + Send + Sync>>;

#[tauri::command]
pub async fn rdp_open(
    app: AppHandle,
    tab_id: String,
    config: RdpOpenConfig,
    frames: Channel<InvokeResponseBody>,
    sessions: State<'_, RdpSessions>,
) -> Result<RdpReady, String> {
    if let Some(old) = sessions.0.lock().await.remove(&tab_id) {
        let _ = old.send(RdpCmd::Close);
    }

    let (tx, rx) = mpsc::unbounded_channel();
    sessions.0.lock().await.insert(tab_id.clone(), tx.clone());
    let map = sessions.0.clone();
    let clipboard_tx = tx.clone();
    let forget = move || async move {
        // Unless a newer session already took the tab
        let mut map = map.lock().await;
        if map.get(&tab_id).is_some_and(|cur| cur.same_channel(&tx)) {
            map.remove(&tab_id);
        }
        tab_id
    };

    // IronRDP keeps non-Send state across awaits (connection sequence, reactivation),
    // so each session gets its own thread with a single-threaded runtime
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    let (ready_tx, ready_rx) = oneshot::channel();
    std::thread::spawn(move || {
        runtime.block_on(async move {
            // Lives as long as the session; without it the session still works
            let clipboard = if config.redirect_clipboard {
                rdp_clipboard::start(clipboard_tx)
                    .inspect_err(|e| eprintln!("RDP clipboard unavailable: {e}"))
                    .ok()
            } else {
                None
            };
            let (result, framed) = match connect(&app, &config, clipboard.as_ref()).await {
                Ok(c) => c,
                Err(e) => {
                    forget().await;
                    let _ = ready_tx.send(Err(e));
                    return;
                }
            };
            let _ = ready_tx.send(Ok(RdpReady {
                width: result.desktop_size.width,
                height: result.desktop_size.height,
            }));
            let outcome = run_session(framed, result, frames, rx, clipboard.as_ref()).await;
            let tab_id = forget().await;
            let _ = app.emit(&format!("rdp_closed_{tab_id}"), outcome.err());
        })
    });
    ready_rx.await.map_err(|_| "RDP session thread stopped".to_owned())?
}

#[tauri::command]
pub async fn rdp_input(tab_id: String, ops: Vec<InputOp>, sessions: State<'_, RdpSessions>) -> Result<(), String> {
    if let Some(tx) = sessions.0.lock().await.get(&tab_id) {
        let _ = tx.send(RdpCmd::Input(ops));
    }
    Ok(())
}

#[tauri::command]
pub async fn rdp_clipboard_sync(tab_id: String, sessions: State<'_, RdpSessions>) -> Result<(), String> {
    if let Some(tx) = sessions.0.lock().await.get(&tab_id) {
        let _ = tx.send(RdpCmd::ClipboardSync);
    }
    Ok(())
}

#[tauri::command]
pub async fn rdp_close(tab_id: String, sessions: State<'_, RdpSessions>) -> Result<(), String> {
    if let Some(tx) = sessions.0.lock().await.remove(&tab_id) {
        let _ = tx.send(RdpCmd::Close);
    }
    Ok(())
}

/// Close every session (frontend reload)
pub async fn close_all(sessions: &RdpSessions) {
    for (_, tx) in sessions.0.lock().await.drain() {
        let _ = tx.send(RdpCmd::Close);
    }
}

fn connector_config(config: &RdpOpenConfig) -> Result<ironrdp_connector::Config, String> {
    let color_depth = match config.color_depth {
        Some(16) => 16,
        _ => 32,
    };
    Ok(ironrdp_connector::Config {
        credentials: Credentials::UsernamePassword {
            username: config.username.clone(),
            password: config.password.clone(),
        },
        domain: config.domain.clone().filter(|d| !d.is_empty()),
        enable_tls: true,
        enable_credssp: true,
        keyboard_type: ironrdp_pdu::gcc::KeyboardType::IBM_ENHANCED,
        keyboard_subtype: 0,
        keyboard_layout: 0,
        keyboard_functional_keys_count: 12,
        ime_file_name: String::new(),
        dig_product_id: String::new(),
        desktop_size: DesktopSize {
            width: config.width.clamp(200, 8192),
            height: config.height.clamp(200, 8192),
        },
        monitor_layout: None,
        desktop_scale_factor: 0,
        desktop_physical_size: None,
        desktop_orientation: None,
        device_scale_factor: None,
        monitor_extended_layout: None,
        relative_mouse_input: false,
        enable_standard_rdp_security: false,
        connection_type: ironrdp_pdu::gcc::ConnectionType::Lan,
        remote_application_mode: false,
        rail_support_level: RailSupportLevel::empty(),
        enable_audio_capture: false,
        support_dyn_vc_gfx_protocol: false,
        bitmap: Some(ironrdp_connector::BitmapConfig {
            color_depth,
            lossy_compression: true,
            codecs: client_codecs_capabilities(&[])?,
        }),
        client_build: 0,
        client_name: "parsec".to_owned(),
        client_dir: String::new(),
        platform: if cfg!(windows) {
            MajorPlatformType::WINDOWS
        } else if cfg!(target_os = "macos") {
            MajorPlatformType::MACINTOSH
        } else {
            MajorPlatformType::UNIX
        },
        hardware_id: None,
        license_cache: None,
        enable_server_pointer: true,
        // Log on with the saved password instead of showing the server's login screen
        autologon: !config.password.is_empty(),
        enable_audio_playback: false,
        request_data: None,
        pointer_software_rendering: false,
        multitransport_flags: None,
        compression_type: Some(ironrdp_pdu::rdp::client_info::CompressionType::K64),
        performance_flags: PerformanceFlags::default(),
        timezone_info: TimezoneInfo::default(),
        alternate_shell: String::new(),
        work_dir: String::new(),
    })
}

async fn connect(
    app: &AppHandle,
    config: &RdpOpenConfig,
    clipboard: Option<&NativeClipboard>,
) -> Result<(ConnectionResult, UpgradedFramed), String> {
    let stream = TcpStream::connect((config.host.as_str(), config.port))
        .await
        .map_err(|e| format!("Cannot reach {}:{} — {e}", config.host, config.port))?;
    let _ = stream.set_nodelay(true);
    let client_addr = stream.local_addr().map_err(|e| e.to_string())?;

    let mut framed = TokioFramed::new(stream);
    let mut connector = ClientConnector::new(connector_config(config)?, client_addr);
    if let Some(clipboard) = clipboard {
        connector.attach_static_channel(clipboard.channel());
    }
    let should_upgrade = ironrdp_tokio::connect_begin(&mut framed, &mut connector)
        .await
        .map_err(connector_error)?;

    let (stream, leftover) = framed.into_inner();
    // RDP servers mostly use self-signed certificates: the key is pinned on first use instead
    let (tls_stream, cert) = ironrdp_tls::upgrade(stream, &config.host)
        .await
        .map_err(|e| format!("TLS handshake failed: {e}"))?;
    let server_public_key = ironrdp_tls::extract_tls_server_public_key(&cert)
        .ok_or("Cannot read the server certificate key")?
        .to_owned();
    if !config.ignore_certificate {
        check_server_key(app, config, &server_public_key)?;
    }

    let upgraded = ironrdp_tokio::mark_as_upgraded(should_upgrade, &mut connector);
    let erased: Box<dyn AsyncReadWrite + Unpin + Send + Sync> = Box::new(tls_stream);
    let mut framed = TokioFramed::new_with_leftover(erased, leftover);

    let outcome = ironrdp_tokio::connect_finalize(
        upgraded,
        connector,
        &mut framed,
        &mut ReqwestNetworkClient::new(),
        config.host.clone().into(),
        server_public_key,
        None,
    )
    .await
    .map_err(connector_error)?;
    let result = outcome.into_connected().map_err(connector_error)?;
    Ok((result, framed))
}

fn connector_error(e: ironrdp_connector::ConnectorError) -> String {
    // The chain carries the useful part (e.g. "logon failure" from CredSSP)
    let mut msg = e.to_string();
    let mut source = std::error::Error::source(&e);
    while let Some(s) = source {
        msg.push_str(": ");
        msg.push_str(&s.to_string());
        source = s.source();
    }
    msg
}

// ── Server key pinning ─────────────────────────────────────────────────────

fn known_keys_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("rdp_known_hosts.json"))
}

fn fingerprint(key: &[u8]) -> String {
    Sha256::digest(key).iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join(":")
}

/// Trust on first use, like SSH known_hosts. An unknown or changed key fails with
/// `CERT_UNKNOWN:<fp>` / `CERT_CHANGED:<fp>`; the frontend asks and retries with
/// `trust_fingerprint`.
fn check_server_key(app: &AppHandle, config: &RdpOpenConfig, key: &[u8]) -> Result<(), String> {
    let path = known_keys_path(app)?;
    let mut known: HashMap<String, String> = std::fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let host = format!("{}:{}", config.host.to_lowercase(), config.port);
    let fp = fingerprint(key);

    match known.get(&host) {
        Some(saved) if *saved == fp => return Ok(()),
        _ if config.trust_fingerprint.as_deref() == Some(fp.as_str()) => {}
        Some(_) => return Err(format!("CERT_CHANGED:{fp}")),
        None => return Err(format!("CERT_UNKNOWN:{fp}")),
    }
    known.insert(host, fp);
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let json = serde_json::to_string_pretty(&known).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

// ── Active session ─────────────────────────────────────────────────────────

fn union(a: Option<InclusiveRectangle>, b: &InclusiveRectangle) -> InclusiveRectangle {
    match a {
        None => b.clone(),
        Some(a) => InclusiveRectangle {
            left: a.left.min(b.left),
            top: a.top.min(b.top),
            right: a.right.max(b.right),
            bottom: a.bottom.max(b.bottom),
        },
    }
}

/// Tag, x, y, w, h (u16 LE) and opaque RGBA rows of the region
fn encode_region(image: &DecodedImage, r: &InclusiveRectangle) -> Vec<u8> {
    let right = r.right.min(image.width().saturating_sub(1));
    let bottom = r.bottom.min(image.height().saturating_sub(1));
    let (x, y) = (r.left.min(right), r.top.min(bottom));
    let (w, h) = (right - x + 1, bottom - y + 1);
    let mut out = Vec::with_capacity(9 + usize::from(w) * usize::from(h) * 4);
    out.push(MSG_FRAME);
    for v in [x, y, w, h] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    let data = image.data();
    let stride = image.stride();
    for row in usize::from(y)..usize::from(y) + usize::from(h) {
        let start = row * stride + usize::from(x) * 4;
        let line = &data[start..start + usize::from(w) * 4];
        for px in line.chunks_exact(4) {
            out.extend_from_slice(&[px[0], px[1], px[2], 0xff]);
        }
    }
    out
}

fn input_operations(ops: Vec<InputOp>) -> (Vec<Operation>, bool) {
    let mut release_all = false;
    let ops = ops
        .into_iter()
        .filter_map(|op| match op {
            InputOp::Key { code, down } => {
                let sc = Scancode::from_u16(code);
                Some(if down { Operation::KeyPressed(sc) } else { Operation::KeyReleased(sc) })
            }
            InputOp::Unicode { ch, down } => Some(if down {
                Operation::UnicodeKeyPressed(ch)
            } else {
                Operation::UnicodeKeyReleased(ch)
            }),
            InputOp::Move { x, y } => Some(Operation::MouseMove(MousePosition { x, y })),
            InputOp::Button { button, down } => MouseButton::from_web_button(button).map(|b| {
                if down {
                    Operation::MouseButtonPressed(b)
                } else {
                    Operation::MouseButtonReleased(b)
                }
            }),
            InputOp::Wheel { vertical, units } => Some(Operation::WheelRotations(WheelRotations {
                is_vertical: vertical,
                rotation_units: units,
            })),
            InputOp::ReleaseAll => {
                release_all = true;
                None
            }
        })
        .collect();
    (ops, release_all)
}

/// Sent before any frame and whenever the server changes the desktop size
fn resize_message(width: u16, height: u16) -> Vec<u8> {
    let mut msg = vec![MSG_RESIZE];
    msg.extend_from_slice(&width.to_le_bytes());
    msg.extend_from_slice(&height.to_le_bytes());
    msg
}

fn send(frames: &Channel<InvokeResponseBody>, msg: Vec<u8>) -> Result<(), String> {
    frames.send(InvokeResponseBody::Raw(msg)).map_err(|e| e.to_string())
}

/// A message of the OS clipboard bridge → CLIPRDR PDUs for the server
fn clipboard_message(stage: &mut ActiveStage, message: ClipboardMessage) -> Result<Vec<ActiveStageOutput>, String> {
    let Some(cliprdr) = stage.get_svc_processor_mut::<CliprdrClient>() else {
        return Ok(Vec::new());
    };
    let messages = match message {
        ClipboardMessage::SendInitiateCopy(formats) => cliprdr.initiate_copy(&formats),
        ClipboardMessage::SendInitiateFileCopy(files) => cliprdr.initiate_file_copy(files),
        ClipboardMessage::SendFormatData(response) => cliprdr.submit_format_data(response),
        ClipboardMessage::SendInitiatePaste(format) => cliprdr.initiate_paste(format),
        ClipboardMessage::SendFileContentsRequest(request) => cliprdr.request_file_contents(request),
        ClipboardMessage::SendFileContentsResponse(response) => cliprdr.submit_file_contents(response),
        ClipboardMessage::Error(e) => {
            eprintln!("RDP clipboard: {e}");
            return Ok(Vec::new());
        }
    }
    .map_err(|e| format!("Clipboard: {e}"))?;
    let frame = stage.process_svc_processor_messages(messages).map_err(|e| e.to_string())?;
    Ok(vec![ActiveStageOutput::ResponseFrame(frame)])
}

async fn run_session(
    framed: UpgradedFramed,
    result: ConnectionResult,
    frames: Channel<InvokeResponseBody>,
    mut rx: mpsc::UnboundedReceiver<RdpCmd>,
    clipboard: Option<&NativeClipboard>,
) -> Result<(), String> {
    let (mut reader, mut writer) = split_tokio_framed(framed);
    let size = result.desktop_size;
    let mut image = DecodedImage::new(PixelFormat::RgbA32, size.width, size.height);
    let activation_factory = result.activation_factory;
    let mut stage: ActiveStage = ActiveStageBuilder {
        static_channels: result.static_channels,
        user_channel_id: result.user_channel_id,
        io_channel_id: result.io_channel_id,
        message_channel_id: result.message_channel_id,
        share_id: result.share_id,
        compression_type: result.compression_type,
        enable_server_pointer: result.enable_server_pointer,
        pointer_software_rendering: result.pointer_software_rendering,
    }
    .build();
    send(&frames, resize_message(size.width, size.height))?;
    let mut input = Database::new();
    let mut dirty: Option<InclusiveRectangle> = None;
    let mut tick = tokio::time::interval(FRAME_INTERVAL);
    // Drives clipboard lock timeouts
    let mut clipboard_tick = tokio::time::interval(Duration::from_secs(5));
    let mut closing = false;

    loop {
        let outputs = tokio::select! {
            frame = reader.read_pdu() => {
                let (action, payload) = frame.map_err(|e| format!("Connection lost: {e}"))?;
                stage.process(&mut image, action, &payload, None).map_err(|e| e.to_string())?
            }
            cmd = rx.recv() => match cmd {
                Some(RdpCmd::Input(ops)) => {
                    let (ops, release_all) = input_operations(ops);
                    let mut events = input.apply(ops);
                    if release_all {
                        events.extend(input.release_all());
                    }
                    stage.process_fastpath_input(&mut image, &events).map_err(|e| e.to_string())?
                }
                Some(RdpCmd::Clipboard(message)) => clipboard_message(&mut stage, message)?,
                Some(RdpCmd::ClipboardSync) => {
                    if let Some(clipboard) = clipboard {
                        clipboard.sync();
                    }
                    Vec::new()
                }
                Some(RdpCmd::Close) | None => {
                    if closing {
                        return Ok(());
                    }
                    closing = true;
                    stage.graceful_shutdown().map_err(|e| e.to_string())?
                }
            },
            _ = clipboard_tick.tick() => match stage.get_svc_processor_mut::<CliprdrClient>() {
                Some(cliprdr) => {
                    let messages = cliprdr.drive_timeouts().map_err(|e| e.to_string())?;
                    let frame = stage.process_svc_processor_messages(messages).map_err(|e| e.to_string())?;
                    if frame.is_empty() { Vec::new() } else { vec![ActiveStageOutput::ResponseFrame(frame)] }
                }
                None => Vec::new(),
            },
            _ = tick.tick() => {
                if let Some(r) = dirty.take() {
                    send(&frames, encode_region(&image, &r))?;
                }
                if closing {
                    // The server didn't answer the shutdown request in time
                    return Ok(());
                }
                continue;
            }
        };

        for out in outputs {
            match out {
                ActiveStageOutput::ResponseFrame(frame) => writer
                    .write_all(&frame)
                    .await
                    .map_err(|e| format!("Connection lost: {e}"))?,
                ActiveStageOutput::GraphicsUpdate(r) => dirty = Some(union(dirty, &r)),
                ActiveStageOutput::PointerDefault => send(&frames, vec![MSG_POINTER_DEFAULT])?,
                ActiveStageOutput::PointerHidden => send(&frames, vec![MSG_POINTER_HIDDEN])?,
                ActiveStageOutput::PointerBitmap(p) => {
                    let mut msg = vec![MSG_POINTER];
                    for v in [p.width, p.height, p.hotspot_x, p.hotspot_y] {
                        msg.extend_from_slice(&v.to_le_bytes());
                    }
                    msg.extend_from_slice(&p.bitmap_data);
                    send(&frames, msg)?;
                }
                ActiveStageOutput::DeactivateAll => {
                    // Deactivation-Reactivation: the server may change the desktop size
                    let mut activation = activation_factory.create();
                    let mut buf = WriteBuf::new();
                    loop {
                        let written = single_sequence_step_read(&mut reader, &mut activation, &mut buf)
                            .await
                            .map_err(connector_error)?;
                        if written.size().is_some() {
                            writer
                                .write_all(buf.filled())
                                .await
                                .map_err(|e| format!("Connection lost: {e}"))?;
                        }
                        if let ConnectionActivationState::Finalized {
                            desktop_size,
                            share_id,
                            enable_server_pointer,
                            pointer_software_rendering,
                            ..
                        } = activation.connection_activation_state()
                        {
                            image = DecodedImage::new(PixelFormat::RgbA32, desktop_size.width, desktop_size.height);
                            stage.set_fastpath_processor(
                                fast_path::ProcessorBuilder {
                                    io_channel_id: activation.io_channel_id(),
                                    user_channel_id: activation.user_channel_id(),
                                    share_id,
                                    enable_server_pointer,
                                    pointer_software_rendering,
                                }
                                .build(),
                            );
                            stage.set_share_id(share_id);
                            stage.set_enable_server_pointer(enable_server_pointer);
                            dirty = None;
                            send(&frames, resize_message(desktop_size.width, desktop_size.height))?;
                            break;
                        }
                    }
                }
                ActiveStageOutput::Terminate(reason) => {
                    if let Some(r) = dirty.take() {
                        let _ = send(&frames, encode_region(&image, &r));
                    }
                    return if closing { Ok(()) } else { Err(reason.to_string()) };
                }
                _ => {}
            }
        }
    }
}
