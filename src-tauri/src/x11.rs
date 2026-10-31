//! X11 forwarding: programs started on the server show their windows on an
//! X server running on this machine (VcXsrv, Xming, X410…).
//!
//! Like OpenSSH, the server gets a random fake MIT-MAGIC-COOKIE. Each X11
//! channel the server opens must present it; the cookie is then stripped
//! from the connection setup before it goes to the local X server (which is
//! expected to accept local clients, e.g. VcXsrv with "Disable access control").

use std::sync::{Arc, Mutex};

use russh::client::Msg;
use russh::Channel;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

pub const AUTH_PROTOCOL: &str = "MIT-MAGIC-COOKIE-1";

#[derive(Clone)]
pub struct X11Target {
    host: String,
    port: u16,
    pub screen: u32,
    cookie: [u8; 16],
}

impl X11Target {
    /// `:0`, `localhost:0`, `127.0.0.1:1.0` → TCP port 6000 + display number
    pub fn parse(display: &str) -> Result<Self, String> {
        let (host, rest) = display.trim().rsplit_once(':').ok_or_else(|| format!("Bad X display \"{display}\""))?;
        let (num, screen) = rest.split_once('.').unwrap_or((rest, "0"));
        let num: u16 = num.parse().map_err(|_| format!("Bad X display \"{display}\""))?;
        let screen: u32 = screen.parse().map_err(|_| format!("Bad X display \"{display}\""))?;
        let host = if host.is_empty() || host == "localhost" { "127.0.0.1" } else { host };
        let mut cookie = [0u8; 16];
        rand::fill(&mut cookie);
        Ok(Self { host: host.to_string(), port: 6000 + num, screen, cookie })
    }

    pub fn cookie_hex(&self) -> String {
        self.cookie.iter().map(|b| format!("{b:02x}")).collect()
    }
}

/// Set once the shell asked for X11; read when the server opens X11 channels
pub type X11Slot = Arc<Mutex<Option<X11Target>>>;

pub fn accept(channel: Channel<Msg>, slot: &X11Slot) {
    let target = slot.lock().unwrap_or_else(|e| e.into_inner()).clone();
    tokio::spawn(async move {
        let Some(target) = target else {
            let _ = channel.close().await;
            return;
        };
        if let Err(e) = relay(channel, &target).await {
            eprintln!("X11 forwarding: {e}");
        }
    });
}

fn pad4(n: usize) -> usize {
    (n + 3) & !3
}

async fn relay(channel: Channel<Msg>, target: &X11Target) -> Result<(), String> {
    relay_stream(channel.into_stream(), target).await
}

async fn relay_stream<S>(mut remote: S, target: &X11Target) -> Result<(), String>
where
    S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
{
    // Connection setup: byte order, version, then the auth protocol name and data
    let mut head = [0u8; 12];
    remote.read_exact(&mut head).await.map_err(|e| e.to_string())?;
    let u16_at = |i: usize| match head[0] {
        b'B' => u16::from_be_bytes([head[i], head[i + 1]]),
        _ => u16::from_le_bytes([head[i], head[i + 1]]),
    } as usize;
    let (name_len, data_len) = (u16_at(6), u16_at(8));
    let mut auth = vec![0u8; pad4(name_len) + pad4(data_len)];
    remote.read_exact(&mut auth).await.map_err(|e| e.to_string())?;
    let name = &auth[..name_len];
    let data = &auth[pad4(name_len)..pad4(name_len) + data_len];
    if name != AUTH_PROTOCOL.as_bytes() || data != target.cookie {
        return Err("a connection with a wrong X11 cookie was refused".into());
    }

    let mut local = TcpStream::connect((target.host.as_str(), target.port))
        .await
        .map_err(|e| format!("no X server at {}:{} ({e})", target.host, target.port - 6000))?;
    let _ = local.set_nodelay(true);
    // The same setup, without authorization data
    head[6..10].fill(0);
    local.write_all(&head).await.map_err(|e| e.to_string())?;
    tokio::io::copy_bidirectional(&mut local, &mut remote).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn displays() {
        let t = X11Target::parse("localhost:0").unwrap();
        assert_eq!((t.host.as_str(), t.port, t.screen), ("127.0.0.1", 6000, 0));
        let t = X11Target::parse(":1.2").unwrap();
        assert_eq!((t.host.as_str(), t.port, t.screen), ("127.0.0.1", 6001, 2));
        let t = X11Target::parse("192.168.0.5:3").unwrap();
        assert_eq!((t.host.as_str(), t.port), ("192.168.0.5", 6003));
        assert!(X11Target::parse("nonsense").is_err());
        assert_eq!(t.cookie_hex().len(), 32);
    }

    /// Little-endian X11 setup with the given auth name and data
    fn setup(name: &[u8], data: &[u8]) -> Vec<u8> {
        let mut m = vec![b'l', 0, 11, 0, 0, 0];
        m.extend_from_slice(&(name.len() as u16).to_le_bytes());
        m.extend_from_slice(&(data.len() as u16).to_le_bytes());
        m.extend_from_slice(&[0, 0]);
        for part in [name, data] {
            m.extend_from_slice(part);
            m.resize(m.len() + (pad4(part.len()) - part.len()), 0);
        }
        m
    }

    #[tokio::test]
    async fn cookie_is_checked_and_stripped() {
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut target = X11Target::parse("localhost:0").unwrap();
        target.port = server.local_addr().unwrap().port();

        let (mut client, remote) = tokio::io::duplex(1024);
        let t = target.clone();
        let relay = tokio::spawn(async move { relay_stream(remote, &t).await });
        client.write_all(&setup(AUTH_PROTOCOL.as_bytes(), &target.cookie)).await.unwrap();
        client.write_all(b"REQ").await.unwrap();

        let (mut x, _) = server.accept().await.unwrap();
        let mut got = [0u8; 15];
        x.read_exact(&mut got).await.unwrap();
        assert_eq!(&got[..12], &[b'l', 0, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(&got[12..], b"REQ");
        drop(client);
        drop(x);
        let _ = relay.await;

        // A wrong cookie never reaches the X server
        let (mut client, remote) = tokio::io::duplex(1024);
        client.write_all(&setup(AUTH_PROTOCOL.as_bytes(), &[0u8; 16])).await.unwrap();
        assert!(relay_stream(remote, &target).await.unwrap_err().contains("wrong X11 cookie"));
    }
}
