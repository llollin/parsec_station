//! Built-in VNC viewer: an RFB client (vnc-rs) whose screen updates go to the
//! tab's canvas over a binary channel, in the same message format as the
//! built-in RDP viewer.

use std::collections::HashMap;
use std::time::Duration;

use serde::Deserialize;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::{mpsc, Mutex};
use vnc::{ClientKeyEvent, ClientMouseEvent, PixelFormat, Rect, VncConnector, VncEncoding, VncError, VncEvent, X11Event};

const MSG_FRAME: u8 = 1;
const MSG_POINTER: u8 = 2;
const MSG_RESIZE: u8 = 5;
const MSG_COPY: u8 = 6;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// How often the client asks for screen updates (~60 fps at most)
const REFRESH_EVERY: Duration = Duration::from_millis(16);
/// Nap when there's nothing to do
const IDLE_NAP: Duration = Duration::from_millis(4);

#[derive(Default)]
pub struct VncSessions(Mutex<HashMap<String, mpsc::Sender<VncInput>>>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VncOpenConfig {
    host: String,
    port: u16,
    #[serde(default)]
    password: String,
    #[serde(default)]
    view_only: bool,
}

/// Input from the canvas: X11 keysyms and the RFB button mask
#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum InputOp {
    Key { keysym: u32, down: bool },
    Pointer { x: u16, y: u16, buttons: u8 },
}

pub enum VncInput {
    Ops(Vec<InputOp>),
    Close,
}

/// Connects and returns once the session is up; the screen then streams to
/// `frames`, and `vnc_closed_{tab}` (payload: error or null) tells its end.
#[tauri::command]
pub async fn vnc_open(
    app: AppHandle,
    tab_id: String,
    config: VncOpenConfig,
    frames: Channel<InvokeResponseBody>,
    sessions: State<'_, VncSessions>,
) -> Result<(), String> {
    if let Some(old) = sessions.0.lock().await.remove(&tab_id) {
        let _ = old.send(VncInput::Close).await;
    }

    let client = connect(&config).await?;

    let (tx, rx) = mpsc::channel(256);
    sessions.0.lock().await.insert(tab_id.clone(), tx);
    let view_only = config.view_only;
    tokio::spawn(async move {
        let outcome = run_session(&client, &frames, rx, view_only).await;
        let _ = client.close().await;
        let _ = app.emit(&format!("vnc_closed_{tab_id}"), outcome.err());
    });
    Ok(())
}

async fn connect(config: &VncOpenConfig) -> Result<vnc::VncClient, String> {
    let addr = format!("{}:{}", config.host, config.port);
    let tcp = tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::TcpStream::connect((config.host.as_str(), config.port)))
        .await
        .map_err(|_| format!("Connection to {addr} timed out"))?
        .map_err(|e| format!("Failed to connect to {addr}: {e}"))?;
    let _ = tcp.set_nodelay(true);

    let password = config.password.clone();
    VncConnector::new(tcp)
        // Only polled when the server asks for a password
        .set_auth_method(async move {
            if password.is_empty() { Err(VncError::NoPassword) } else { Ok(password) }
        })
        .add_encoding(VncEncoding::Zrle)
        .add_encoding(VncEncoding::Trle)
        .add_encoding(VncEncoding::CopyRect)
        .add_encoding(VncEncoding::Raw)
        .add_encoding(VncEncoding::CursorPseudo)
        .add_encoding(VncEncoding::DesktopSizePseudo)
        .allow_shared(true)
        // [r, g, b, a] in memory — what canvas ImageData wants
        .set_pixel_format(PixelFormat::rgba())
        .build()
        .map_err(vnc_error)?
        .try_start()
        .await
        .map_err(vnc_error)?
        .finish()
        .map_err(vnc_error)
}

#[tauri::command]
pub async fn vnc_input(tab_id: String, ops: Vec<InputOp>, sessions: State<'_, VncSessions>) -> Result<(), String> {
    if let Some(tx) = sessions.0.lock().await.get(&tab_id) {
        let _ = tx.send(VncInput::Ops(ops)).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn vnc_close(tab_id: String, sessions: State<'_, VncSessions>) -> Result<(), String> {
    if let Some(tx) = sessions.0.lock().await.remove(&tab_id) {
        let _ = tx.send(VncInput::Close).await;
    }
    Ok(())
}

pub async fn close_all(sessions: &VncSessions) {
    for (_, tx) in sessions.0.lock().await.drain() {
        let _ = tx.send(VncInput::Close).await;
    }
}

fn vnc_error(e: VncError) -> String {
    match e {
        VncError::NoPassword => "VNC_PASSWORD".to_string(),
        VncError::WrongPassword => "VNC_WRONG_PASSWORD".to_string(),
        e => e.to_string(),
    }
}

/// Ok(()) = closed by the user. vnc-rs keeps its state behind one lock, so
/// events are polled (never awaited) to let input through in between.
async fn run_session(
    client: &vnc::VncClient,
    frames: &Channel<InvokeResponseBody>,
    mut rx: mpsc::Receiver<VncInput>,
    view_only: bool,
) -> Result<(), String> {
    let mut last_refresh = tokio::time::Instant::now();
    loop {
        let mut busy = false;

        loop {
            match rx.try_recv() {
                Ok(VncInput::Close) | Err(mpsc::error::TryRecvError::Disconnected) => return Ok(()),
                Ok(VncInput::Ops(ops)) => {
                    busy = true;
                    if view_only {
                        continue;
                    }
                    for op in ops {
                        let event = match op {
                            InputOp::Key { keysym, down } => X11Event::KeyEvent(ClientKeyEvent { keycode: keysym, down }),
                            InputOp::Pointer { x, y, buttons } => {
                                X11Event::PointerEvent(ClientMouseEvent { position_x: x, position_y: y, bottons: buttons })
                            }
                        };
                        client.input(event).await.map_err(|e| e.to_string())?;
                    }
                }
                Err(mpsc::error::TryRecvError::Empty) => break,
            }
        }

        while let Some(event) = client.poll_event().await.map_err(|e| e.to_string())? {
            busy = true;
            handle_event(event, frames)?;
        }

        if last_refresh.elapsed() >= REFRESH_EVERY {
            client.input(X11Event::Refresh).await.map_err(|e| e.to_string())?;
            last_refresh = tokio::time::Instant::now();
        }
        if !busy {
            tokio::time::sleep(IDLE_NAP).await;
        }
    }
}

fn handle_event(event: VncEvent, frames: &Channel<InvokeResponseBody>) -> Result<(), String> {
    match event {
        VncEvent::SetResolution(screen) => {
            let mut msg = vec![MSG_RESIZE];
            msg.extend_from_slice(&screen.width.to_le_bytes());
            msg.extend_from_slice(&screen.height.to_le_bytes());
            send(frames, msg)
        }
        VncEvent::RawImage(rect, data) => send(frames, frame_message(&rect, &data)),
        VncEvent::Copy(dst, src) => {
            let mut msg = vec![MSG_COPY];
            for v in [dst.x, dst.y, dst.width, dst.height, src.x, src.y] {
                msg.extend_from_slice(&v.to_le_bytes());
            }
            send(frames, msg)
        }
        // Rect x/y is the hotspot; the alpha comes from the cursor's bitmask
        VncEvent::SetCursor(rect, data) => {
            let mut msg = vec![MSG_POINTER];
            for v in [rect.width, rect.height, rect.x, rect.y] {
                msg.extend_from_slice(&v.to_le_bytes());
            }
            msg.extend_from_slice(&data);
            send(frames, msg)
        }
        VncEvent::Error(e) => Err(e),
        _ => Ok(()),
    }
}

/// Tag, x, y, w, h (u16 LE) and RGBA rows. Servers leave the alpha byte at 0.
fn frame_message(rect: &Rect, data: &[u8]) -> Vec<u8> {
    let mut msg = Vec::with_capacity(9 + data.len());
    msg.push(MSG_FRAME);
    for v in [rect.x, rect.y, rect.width, rect.height] {
        msg.extend_from_slice(&v.to_le_bytes());
    }
    let start = msg.len();
    msg.extend_from_slice(data);
    for px in msg[start..].chunks_exact_mut(4) {
        px[3] = 0xff;
    }
    msg
}

fn send(frames: &Channel<InvokeResponseBody>, msg: Vec<u8>) -> Result<(), String> {
    frames.send(InvokeResponseBody::Raw(msg)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex as StdMutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// Just enough of an RFB 3.8 server: no auth, a 2×1 screen, one Raw
    /// update per request; reports the key events it receives.
    async fn fake_server(listener: tokio::net::TcpListener, keys: tokio::sync::mpsc::Sender<u32>) {
        let (mut s, _) = listener.accept().await.unwrap();
        s.write_all(b"RFB 003.008
").await.unwrap();
        let mut version = [0u8; 12];
        s.read_exact(&mut version).await.unwrap();
        s.write_all(&[1, 1]).await.unwrap(); // one security type: None
        let mut chosen = [0u8; 1];
        s.read_exact(&mut chosen).await.unwrap();
        s.write_all(&0u32.to_be_bytes()).await.unwrap(); // SecurityResult OK
        let mut shared = [0u8; 1];
        s.read_exact(&mut shared).await.unwrap();
        // ServerInit: 2×1, 32 bpp true colour, name "t"
        let mut init = vec![0, 2, 0, 1];
        init.extend_from_slice(&[32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]);
        init.extend_from_slice(&1u32.to_be_bytes());
        init.push(b't');
        s.write_all(&init).await.unwrap();
        let mut sent_frame = false;
        loop {
            let mut kind = [0u8; 1];
            if s.read_exact(&mut kind).await.is_err() {
                return;
            }
            match kind[0] {
                0 => { let mut b = [0u8; 19]; s.read_exact(&mut b).await.unwrap(); }
                2 => {
                    let mut b = [0u8; 3];
                    s.read_exact(&mut b).await.unwrap();
                    let n = u16::from_be_bytes([b[1], b[2]]) as usize;
                    let mut e = vec![0u8; n * 4];
                    s.read_exact(&mut e).await.unwrap();
                }
                3 => {
                    let mut b = [0u8; 9];
                    s.read_exact(&mut b).await.unwrap();
                    if !sent_frame {
                        sent_frame = true;
                        // FramebufferUpdate, 1 rect at 0,0 2×1 Raw: red, green (alpha byte 0)
                        let mut m = vec![0, 0, 0, 1, 0, 0, 0, 0, 0, 2, 0, 1];
                        m.extend_from_slice(&0i32.to_be_bytes());
                        m.extend_from_slice(&[255, 0, 0, 0, 0, 255, 0, 0]);
                        s.write_all(&m).await.unwrap();
                    }
                }
                4 => {
                    let mut b = [0u8; 7];
                    s.read_exact(&mut b).await.unwrap();
                    let _ = keys.send(u32::from_be_bytes([b[3], b[4], b[5], b[6]])).await;
                }
                5 => { let mut b = [0u8; 5]; s.read_exact(&mut b).await.unwrap(); }
                other => panic!("unexpected client message {other}"),
            }
        }
    }

    #[tokio::test]
    async fn screen_reaches_the_canvas_and_keys_reach_the_server() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let (key_tx, mut key_rx) = tokio::sync::mpsc::channel(8);
        tokio::spawn(fake_server(listener, key_tx));

        let config = VncOpenConfig { host: "127.0.0.1".into(), port, password: String::new(), view_only: false };
        let client = connect(&config).await.unwrap();
        let got: Arc<StdMutex<Vec<Vec<u8>>>> = Arc::default();
        let sink = got.clone();
        let frames = Channel::new(move |body| {
            if let InvokeResponseBody::Raw(b) = body {
                sink.lock().unwrap().push(b);
            }
            Ok(())
        });
        let (tx, rx) = mpsc::channel(8);
        tx.send(VncInput::Ops(vec![InputOp::Key { keysym: 0x61, down: true }])).await.unwrap();
        let session = tokio::spawn(async move { run_session(&client, &frames, rx, false).await });

        let key = tokio::time::timeout(Duration::from_secs(5), key_rx.recv()).await.unwrap();
        assert_eq!(key, Some(0x61));
        tokio::time::timeout(Duration::from_secs(5), async {
            while !got.lock().unwrap().iter().any(|m| m[0] == MSG_FRAME) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("no frame");
        tx.send(VncInput::Close).await.unwrap();
        assert_eq!(session.await.unwrap(), Ok(()));

        let msgs = got.lock().unwrap();
        assert!(msgs.iter().any(|m| m[..] == [MSG_RESIZE, 2, 0, 1, 0]));
        let frame = msgs.iter().find(|m| m[0] == MSG_FRAME).unwrap();
        assert_eq!(&frame[1..9], &[0, 0, 0, 0, 2, 0, 1, 0]);
        assert_eq!(&frame[9..], &[255, 0, 0, 255, 0, 255, 0, 255]);
    }
}
