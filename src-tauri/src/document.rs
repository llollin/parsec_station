//! Bounded, in-memory access for the editor and read-only previews.
use crate::{ftp_cwd, get_sftp, take_ftp, FtpState, NativeTlsFtpStream, SftpState};
use russh_sftp::protocol::OpenFlags;
use std::io::Read;
use tauri::{ipc::Response, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const LIMIT: usize = 12 * 1024 * 1024;
const TEXT_LIMIT: usize = 2 * 1024 * 1024;
const TOO_LARGE: &str = "DOCUMENT_TOO_LARGE";

#[derive(serde::Deserialize)]
pub struct Edit {
    expected: String,
    content: String,
}

// None means read-only or conflict. Never trust just a timestamp or length.
fn replacement<'a>(bytes: &[u8], edit: Option<&'a Edit>) -> Result<Option<&'a [u8]>, String> {
    if bytes.len() > LIMIT {
        return Err(TOO_LARGE.into());
    }
    let Some(edit) = edit else { return Ok(None) };
    if edit.content.len() > TEXT_LIMIT || bytes.len() > TEXT_LIMIT {
        return Err("DOCUMENT_TEXT_LIMIT".into());
    }
    if bytes.contains(&0) {
        return Err("DOCUMENT_BINARY".into());
    }
    if bytes != edit.expected.as_bytes() {
        return Ok(None);
    }
    Ok(Some(edit.content.as_bytes()))
}

// Return the bytes read, or None after a confirmed write. Keep the FTP
// connection lock across the comparison and upload, including on a retry.
fn ftp_document(
    ftp: &mut NativeTlsFtpStream,
    path: &str,
    edit: Option<Edit>,
) -> Result<Option<Vec<u8>>, String> {
    if path.contains(['\r', '\n']) {
        return Err("Invalid FTP path".into());
    }
    if ftp.size(path).is_ok_and(|size| size > LIMIT) {
        return Err(TOO_LARGE.into());
    }
    let mut stream = ftp.retr_as_stream(path).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    let read = (&mut stream).take(LIMIT as u64 + 1).read_to_end(&mut bytes);
    if read.is_err() || bytes.len() > LIMIT {
        let _ = ftp.abort(stream);
        return Err(read
            .err()
            .map_or_else(|| TOO_LARGE.into(), |e| e.to_string()));
    }
    ftp.finalize_retr_stream(stream)
        .map_err(|e| e.to_string())?;
    let Some(mut content) = replacement(&bytes, edit.as_ref())? else {
        return Ok(Some(bytes));
    };
    let name = match path.rsplit_once('/') {
        Some((dir, name)) => {
            ftp_cwd(ftp, if dir.is_empty() { "/" } else { dir })?;
            name
        }
        None => path,
    };
    ftp.put_file(name, &mut content)
        .map_err(|e| e.to_string())?;
    Ok(None)
}

async fn sftp_document(
    sftp: &russh_sftp::client::SftpSession,
    path: String,
    edit: Option<Edit>,
) -> Result<Option<Vec<u8>>, String> {
    let mut bytes = Vec::new();
    let file = sftp.open(&path).await.map_err(|e| e.to_string())?;
    file.take(LIMIT as u64 + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(|e| e.to_string())?;
    let Some(content) = replacement(&bytes, edit.as_ref())? else {
        return Ok(Some(bytes));
    };
    let mut out = sftp
        .open_with_flags(&path, OpenFlags::WRITE | OpenFlags::TRUNCATE)
        .await
        .map_err(|e| e.to_string())?;
    out.write_all(content).await.map_err(|e| e.to_string())?;
    out.shutdown().await.map_err(|e| e.to_string())?;
    Ok(None)
}

async fn access(
    proto: String,
    tab_id: String,
    path: String,
    edit: Option<Edit>,
    sftp_state: State<'_, SftpState>,
    ftp_state: State<'_, FtpState>,
) -> Result<Option<Vec<u8>>, String> {
    match proto.as_str() {
        "ftp" => {
            let _guard = ftp_state.acquire(&tab_id).await;
            let mut conn = take_ftp(&ftp_state, &tab_id).await?;
            let (result, conn) = tokio::task::spawn_blocking(move || {
                let result = ftp_document(&mut conn.inner, &path, edit);
                (result, conn)
            })
            .await
            .map_err(|e| e.to_string())?;
            ftp_state.0.lock().await.insert(tab_id, conn);
            result
        }
        "sftp" => {
            let sftp = get_sftp(&sftp_state, &tab_id).await?;
            sftp_document(&sftp, path, edit).await
        }
        _ => Err("Invalid file protocol".into()),
    }
}

#[tauri::command]
pub async fn read_remote_document(
    proto: String,
    tab_id: String,
    path: String,
    sftp_state: State<'_, SftpState>,
    ftp_state: State<'_, FtpState>,
) -> Result<Response, String> {
    let bytes = access(proto, tab_id, path, None, sftp_state, ftp_state).await?;
    Ok(Response::new(bytes.unwrap_or_default()))
}

/// A conflict returns the server version. Overwrite must compare against that
/// exact version again, so a second change during the prompt is also caught.
#[tauri::command]
pub async fn save_remote_document(
    proto: String,
    tab_id: String,
    path: String,
    edit: Edit,
    sftp_state: State<'_, SftpState>,
    ftp_state: State<'_, FtpState>,
) -> Result<Option<String>, String> {
    access(proto, tab_id, path, Some(edit), sftp_state, ftp_state)
        .await?
        .map(|bytes| String::from_utf8(bytes).map_err(|_| "DOCUMENT_BINARY".to_string()))
        .transpose()
}

#[cfg(test)]
mod tests {
    use super::*;
    use russh_sftp::{
        protocol::{Data, FileAttributes, Handle, Status, StatusCode},
        server,
    };

    struct MemoryFile(Vec<u8>);

    impl server::Handler for MemoryFile {
        type Error = StatusCode;
        fn unimplemented(&self) -> StatusCode {
            StatusCode::Failure
        }

        async fn open(
            &mut self,
            id: u32,
            handle: String,
            flags: OpenFlags,
            _: FileAttributes,
        ) -> Result<Handle, StatusCode> {
            if flags.contains(OpenFlags::TRUNCATE) {
                self.0.clear();
            }
            Ok(Handle { id, handle })
        }

        async fn read(
            &mut self,
            id: u32,
            _: String,
            offset: u64,
            len: u32,
        ) -> Result<Data, StatusCode> {
            let start = offset as usize;
            if start >= self.0.len() {
                return Err(StatusCode::Eof);
            }
            let end = (start + len as usize).min(self.0.len());
            Ok(Data {
                id,
                data: self.0[start..end].to_vec(),
            })
        }

        async fn write(
            &mut self,
            _: u32,
            _: String,
            offset: u64,
            data: Vec<u8>,
        ) -> Result<Status, StatusCode> {
            assert_eq!(offset as usize, self.0.len());
            self.0.extend(data);
            Err(StatusCode::Ok)
        }

        async fn close(&mut self, _: u32, _: String) -> Result<Status, StatusCode> {
            Err(StatusCode::Ok)
        }
    }

    #[tokio::test]
    async fn sftp_detects_conflict_before_truncating_and_can_save_shorter_file() {
        let (client, server) = tokio::io::duplex(65536);
        let original = "x".repeat(90000);
        server::run(server, MemoryFile(original.clone().into_bytes())).await;
        let session = russh_sftp::client::SftpSession::new(client).await.unwrap();
        let request = |edit| sftp_document(&session, "/test".into(), edit);
        let edit = |expected| {
            Some(Edit {
                expected,
                content: "ok".into(),
            })
        };
        let conflict = request(edit("y".repeat(90000))).await.unwrap();
        assert_eq!(conflict.as_deref(), Some(original.as_bytes()));
        assert_eq!(request(edit(original)).await.unwrap(), None);
        assert_eq!(request(None).await.unwrap(), Some(b"ok".to_vec()));
    }

    #[test]
    fn ftp_conflict_does_not_issue_store() {
        check_ftp_write(false);
    }

    #[test]
    fn ftp_disconnect_before_transfer_confirmation_is_not_success() {
        check_ftp_write(true);
    }

    fn check_ftp_write(disconnect: bool) {
        use std::{
            io::{BufRead, BufReader, Write},
            net::TcpListener,
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let data = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = data.local_addr().unwrap().port();
            let mut file = b"abc".to_vec();
            let mut writes = 0;
            write!(socket, "220 Ready\r\n").unwrap();
            for line in BufReader::new(socket.try_clone().unwrap()).lines() {
                match line.unwrap().as_str() {
                    "SIZE /test" => write!(socket, "213 {}\r\n", file.len()).unwrap(),
                    "PASV" => write!(
                        socket,
                        "227 Passive (127,0,0,1,{},{})\r\n",
                        port / 256,
                        port % 256
                    )
                    .unwrap(),
                    "CWD /" => write!(socket, "250 OK\r\n").unwrap(),
                    cmd @ ("RETR /test" | "STOR test") => {
                        write!(socket, "150 Ready\r\n").unwrap();
                        let (mut stream, _) = data.accept().unwrap();
                        if cmd == "RETR /test" {
                            stream.write_all(&file).unwrap();
                        } else {
                            writes += 1;
                            file.clear();
                            stream.read_to_end(&mut file).unwrap();
                        }
                        drop(stream);
                        if disconnect && writes > 0 {
                            break;
                        }
                        write!(socket, "226 Done\r\n").unwrap();
                    }
                    other => panic!("Unexpected command {other}"),
                }
            }
            (writes, file)
        });
        let mut ftp = NativeTlsFtpStream::connect(address).unwrap();
        let edit = |expected: &str| {
            Some(Edit {
                expected: expected.into(),
                content: "ok".into(),
            })
        };
        assert_eq!(
            ftp_document(&mut ftp, "/test", edit("abd")).unwrap(),
            Some(b"abc".to_vec())
        );
        let result = ftp_document(&mut ftp, "/test", edit("abc"));
        if disconnect {
            assert!(result.is_err());
        } else {
            assert_eq!(result.unwrap(), None);
        }
        drop(ftp);
        assert_eq!(server.join().unwrap(), (1, b"ok".to_vec()));
    }

    #[test]
    fn compare_before_write() {
        let edit = Edit {
            expected: "abc".into(),
            content: "xyz".into(),
        };
        assert_eq!(replacement(b"abc", None).unwrap(), None);
        assert_eq!(replacement(b"abc", Some(&edit)).unwrap(), Some(&b"xyz"[..]));
        assert_eq!(replacement(b"abd", Some(&edit)).unwrap(), None);
        assert_eq!(replacement(b"", Some(&edit)).unwrap(), None);
        assert!(replacement(&vec![0; LIMIT + 1], None).is_err());
    }
}
