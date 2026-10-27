//! SSH port forwarding over an established connection:
//! local (-L), remote (-R) and dynamic SOCKS5 (-D).

use std::collections::HashMap;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::sync::Arc;

use russh::client::{Handle, Msg};
use russh::Channel;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;

use crate::ClientHandler;

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ForwardKind {
    Local,
    Remote,
    Dynamic,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ForwardSpec {
    kind: ForwardKind,
    /// Local (L, D) or remote (R) address to listen on
    bind_host: Option<String>,
    bind_port: u16,
    /// Where connections go (L: as seen from the server, R: as seen from this machine)
    dest_host: Option<String>,
    dest_port: Option<u16>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ForwardStatus {
    label: String,
    ok: bool,
    error: Option<String>,
}

/// Remote forwards registered on the server: bound remote port → local destination.
/// Shared with the connection handler, which receives the server's forwarded channels.
pub type RemoteForwards = Arc<std::sync::Mutex<HashMap<u32, (String, u16)>>>;

/// Aborts the forwarding listeners when the SSH session ends.
pub struct ForwardTasks(Vec<JoinHandle<()>>);

impl Drop for ForwardTasks {
    fn drop(&mut self) {
        for task in &self.0 {
            task.abort();
        }
    }
}

fn label(spec: &ForwardSpec) -> String {
    let bind = spec.bind_host.as_deref().unwrap_or("localhost");
    let dest = format!(
        "{}:{}",
        spec.dest_host.as_deref().unwrap_or("localhost"),
        spec.dest_port.unwrap_or(0)
    );
    match spec.kind {
        ForwardKind::Local => format!("L {bind}:{} → {dest}", spec.bind_port),
        ForwardKind::Remote => format!("R {bind}:{} → {dest}", spec.bind_port),
        ForwardKind::Dynamic => format!("D {bind}:{} (SOCKS5)", spec.bind_port),
    }
}

/// Starts every forward; one failing (e.g. port already in use) doesn't stop the others.
pub async fn start(
    handle: Arc<Handle<ClientHandler>>,
    specs: &[ForwardSpec],
    remote: &RemoteForwards,
) -> (ForwardTasks, Vec<ForwardStatus>) {
    let mut tasks = Vec::new();
    let mut statuses = Vec::new();

    for spec in specs {
        let result = match spec.kind {
            ForwardKind::Local | ForwardKind::Dynamic => {
                start_listener(handle.clone(), spec.clone()).await.map(|t| tasks.push(t))
            }
            ForwardKind::Remote => start_remote(&handle, spec, remote).await,
        };
        statuses.push(ForwardStatus {
            label: label(spec),
            ok: result.is_ok(),
            error: result.err(),
        });
    }
    (ForwardTasks(tasks), statuses)
}

async fn start_listener(
    handle: Arc<Handle<ClientHandler>>,
    spec: ForwardSpec,
) -> Result<JoinHandle<()>, String> {
    let bind_host = spec.bind_host.clone().unwrap_or_else(|| "127.0.0.1".into());
    let listener = TcpListener::bind((bind_host.as_str(), spec.bind_port))
        .await
        .map_err(|e| format!("Can't listen on {bind_host}:{}: {e}", spec.bind_port))?;

    if spec.kind == ForwardKind::Local
        && (spec.dest_host.as_deref().unwrap_or("").is_empty() || spec.dest_port.is_none())
    {
        return Err("Destination host and port are required".into());
    }

    Ok(tokio::spawn(async move {
        while let Ok((socket, peer)) = listener.accept().await {
            let handle = handle.clone();
            let spec = spec.clone();
            tokio::spawn(async move {
                let _ = socket.set_nodelay(true);
                let result = match spec.kind {
                    ForwardKind::Dynamic => serve_socks5(&handle, socket, peer).await,
                    _ => {
                        let host = spec.dest_host.unwrap_or_default();
                        let port = spec.dest_port.unwrap_or(0);
                        match open_direct(&handle, &host, port, peer).await {
                            Ok(channel) => pipe(socket, channel).await,
                            Err(e) => Err(e),
                        }
                    }
                };
                if let Err(e) = result {
                    eprintln!("Port forward connection from {peer} failed: {e}");
                }
            });
        }
    }))
}

async fn start_remote(
    handle: &Handle<ClientHandler>,
    spec: &ForwardSpec,
    remote: &RemoteForwards,
) -> Result<(), String> {
    let dest_host = spec.dest_host.clone().filter(|h| !h.is_empty()).unwrap_or_else(|| "127.0.0.1".into());
    let dest_port = spec.dest_port.ok_or("Destination port is required")?;
    let bind_host = spec.bind_host.clone().unwrap_or_else(|| "localhost".into());

    let bound = handle
        .tcpip_forward(bind_host.as_str(), spec.bind_port as u32)
        .await
        .map_err(|e| format!("Server refused to listen on {bind_host}:{}: {e}", spec.bind_port))?;
    // Port 0 lets the server pick one — it reports the real port back
    let port = if spec.bind_port == 0 { bound } else { spec.bind_port as u32 };
    remote.lock().unwrap_or_else(|e| e.into_inner()).insert(port, (dest_host, dest_port));
    Ok(())
}

/// Connects a channel the server opened for a remote forward to its local destination.
pub fn accept_remote(channel: Channel<Msg>, connected_port: u32, remote: &RemoteForwards) {
    let dest = remote.lock().unwrap_or_else(|e| e.into_inner()).get(&connected_port).cloned();
    tokio::spawn(async move {
        let Some((host, port)) = dest else {
            let _ = channel.close().await;
            return;
        };
        match TcpStream::connect((host.as_str(), port)).await {
            Ok(socket) => {
                let _ = socket.set_nodelay(true);
                if let Err(e) = pipe(socket, channel).await {
                    eprintln!("Remote forward to {host}:{port} failed: {e}");
                }
            }
            Err(e) => {
                eprintln!("Remote forward: can't connect to {host}:{port}: {e}");
                let _ = channel.close().await;
            }
        }
    });
}

async fn open_direct(
    handle: &Handle<ClientHandler>,
    host: &str,
    port: u16,
    peer: std::net::SocketAddr,
) -> Result<Channel<Msg>, String> {
    handle
        .channel_open_direct_tcpip(host, port as u32, peer.ip().to_string(), peer.port() as u32)
        .await
        .map_err(|e| format!("Server can't reach {host}:{port}: {e}"))
}

async fn pipe(mut socket: TcpStream, channel: Channel<Msg>) -> Result<(), String> {
    let mut stream = channel.into_stream();
    tokio::io::copy_bidirectional(&mut socket, &mut stream)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

// ─── SOCKS5 (RFC 1928), CONNECT without authentication ───────────────────────

const SOCKS_VERSION: u8 = 5;
const SOCKS_NO_AUTH: u8 = 0;
const SOCKS_NO_ACCEPTABLE: u8 = 0xff;
const SOCKS_CMD_CONNECT: u8 = 1;
const REPLY_OK: u8 = 0;
const REPLY_HOST_UNREACHABLE: u8 = 4;
const REPLY_CMD_UNSUPPORTED: u8 = 7;
const REPLY_ADDR_UNSUPPORTED: u8 = 8;

async fn socks_reply(socket: &mut TcpStream, code: u8) -> std::io::Result<()> {
    socket.write_all(&[SOCKS_VERSION, code, 0, 1, 0, 0, 0, 0, 0, 0]).await
}

/// Reads a SOCKS5 CONNECT request and returns the requested host and port.
async fn socks_handshake(socket: &mut TcpStream) -> Result<(String, u16), String> {
    let io = |e: std::io::Error| e.to_string();

    let mut head = [0u8; 2];
    socket.read_exact(&mut head).await.map_err(io)?;
    if head[0] != SOCKS_VERSION {
        return Err(format!("Unsupported SOCKS version {}", head[0]));
    }
    let mut methods = vec![0u8; head[1] as usize];
    socket.read_exact(&mut methods).await.map_err(io)?;
    if !methods.contains(&SOCKS_NO_AUTH) {
        socket.write_all(&[SOCKS_VERSION, SOCKS_NO_ACCEPTABLE]).await.map_err(io)?;
        return Err("Client requires SOCKS authentication".into());
    }
    socket.write_all(&[SOCKS_VERSION, SOCKS_NO_AUTH]).await.map_err(io)?;

    let mut req = [0u8; 4];
    socket.read_exact(&mut req).await.map_err(io)?;
    if req[1] != SOCKS_CMD_CONNECT {
        socks_reply(socket, REPLY_CMD_UNSUPPORTED).await.map_err(io)?;
        return Err(format!("Unsupported SOCKS command {}", req[1]));
    }
    let host = match req[3] {
        1 => {
            let mut a = [0u8; 4];
            socket.read_exact(&mut a).await.map_err(io)?;
            Ipv4Addr::from(a).to_string()
        }
        3 => {
            let len = socket.read_u8().await.map_err(io)?;
            let mut name = vec![0u8; len as usize];
            socket.read_exact(&mut name).await.map_err(io)?;
            String::from_utf8(name).map_err(|_| "Invalid host name".to_string())?
        }
        4 => {
            let mut a = [0u8; 16];
            socket.read_exact(&mut a).await.map_err(io)?;
            Ipv6Addr::from(a).to_string()
        }
        other => {
            socks_reply(socket, REPLY_ADDR_UNSUPPORTED).await.map_err(io)?;
            return Err(format!("Unsupported address type {other}"));
        }
    };
    let port = socket.read_u16().await.map_err(io)?;
    Ok((host, port))
}

async fn serve_socks5(
    handle: &Handle<ClientHandler>,
    mut socket: TcpStream,
    peer: std::net::SocketAddr,
) -> Result<(), String> {
    let (host, port) = socks_handshake(&mut socket).await?;
    match open_direct(handle, &host, port, peer).await {
        Ok(channel) => {
            socks_reply(&mut socket, REPLY_OK).await.map_err(|e| e.to_string())?;
            pipe(socket, channel).await
        }
        Err(e) => {
            let _ = socks_reply(&mut socket, REPLY_HOST_UNREACHABLE).await;
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn socks5_handshake_parses_domain_connect() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let client = tokio::spawn(async move {
            let mut s = TcpStream::connect(addr).await.unwrap();
            s.write_all(&[5, 1, 0]).await.unwrap();
            let mut choice = [0u8; 2];
            s.read_exact(&mut choice).await.unwrap();
            assert_eq!(choice, [5, 0]);
            let mut req = vec![5, 1, 0, 3, 11];
            req.extend_from_slice(b"example.com");
            req.extend_from_slice(&443u16.to_be_bytes());
            s.write_all(&req).await.unwrap();
            s
        });
        let (mut server_side, _) = listener.accept().await.unwrap();
        let target = socks_handshake(&mut server_side).await.unwrap();
        assert_eq!(target, ("example.com".to_string(), 443));
        client.await.unwrap();
    }

    #[tokio::test]
    async fn socks5_rejects_auth_only_clients() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let client = tokio::spawn(async move {
            let mut s = TcpStream::connect(addr).await.unwrap();
            s.write_all(&[5, 1, 2]).await.unwrap(); // username/password only
            let mut choice = [0u8; 2];
            s.read_exact(&mut choice).await.unwrap();
            choice
        });
        let (mut server_side, _) = listener.accept().await.unwrap();
        assert!(socks_handshake(&mut server_side).await.is_err());
        assert_eq!(client.await.unwrap(), [5, 0xff]);
    }
}
