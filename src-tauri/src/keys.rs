//! SSH key management: the keys in ~/.ssh, generating new ones and putting a
//! public key into a server's authorized_keys (what `ssh-copy-id` does).

use std::path::{Path, PathBuf};

use russh::keys::ssh_key::{self, Algorithm, EcdsaCurve, HashAlg, LineEnding, PrivateKey, PublicKey};
use serde::Serialize;
use tauri::State;

use crate::{SftpState, SshState};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyInfo {
    path: String,
    name: String,
    /// ssh-ed25519, ssh-rsa, ecdsa-sha2-nistp256…; empty when it can't be read
    algorithm: String,
    /// SHA256:… like `ssh-keygen -l`
    fingerprint: String,
    comment: String,
    encrypted: bool,
    /// The OpenSSH public key line, ready for authorized_keys
    public_key: String,
    ppk: bool,
}

fn ssh_dir() -> Result<PathBuf, String> {
    Ok(PathBuf::from(crate::local_home_dir()?).join(".ssh"))
}

fn public_info(path: &Path, public: &PublicKey, encrypted: bool, ppk: bool) -> KeyInfo {
    KeyInfo {
        path: path.to_string_lossy().into_owned(),
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        algorithm: public.algorithm().to_string(),
        fingerprint: public.fingerprint(HashAlg::Sha256).to_string(),
        comment: public.comment().to_string(),
        encrypted,
        public_key: public.to_openssh().unwrap_or_default(),
        ppk,
    }
}

/// Reads what can be read without the passphrase: OpenSSH keys keep the
/// public half in clear, PuTTY keys too (but ssh-key only parses them whole).
fn read_key(path: &Path) -> Option<KeyInfo> {
    let text = std::fs::read_to_string(path).ok()?;
    let ppk = text.trim_start().starts_with("PuTTY-User-Key-File-");
    if !ppk && !text.contains("PRIVATE KEY-----") {
        return None;
    }
    // A matching .pub has the comment the user chose
    let pub_file = std::fs::read_to_string(path.with_extension(match path.extension() {
        Some(ext) => format!("{}.pub", ext.to_string_lossy()),
        None => "pub".into(),
    }))
    .ok()
    .and_then(|t| PublicKey::from_openssh(t.trim()).ok());

    if let Ok(key) = PrivateKey::from_openssh(&text) {
        let public = pub_file.unwrap_or_else(|| key.public_key().clone());
        return Some(public_info(path, &public, key.is_encrypted(), false));
    }
    match russh::keys::decode_secret_key(&text, None) {
        Ok(key) => Some(public_info(path, pub_file.as_ref().unwrap_or(key.public_key()), false, ppk)),
        Err(russh::keys::Error::KeyIsEncrypted) => Some(match pub_file {
            Some(public) => public_info(path, &public, true, ppk),
            None => KeyInfo {
                path: path.to_string_lossy().into_owned(),
                name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                algorithm: String::new(),
                fingerprint: String::new(),
                comment: String::new(),
                encrypted: true,
                public_key: String::new(),
                ppk,
            },
        }),
        Err(_) => None,
    }
}

/// Private keys in ~/.ssh (OpenSSH, PEM and PuTTY .ppk).
#[tauri::command]
pub async fn ssh_keys_list() -> Result<Vec<KeyInfo>, String> {
    let dir = ssh_dir()?;
    tokio::task::spawn_blocking(move || {
        let Ok(entries) = std::fs::read_dir(&dir) else { return Vec::new() };
        let mut keys: Vec<KeyInfo> = entries
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.is_file() && p.extension().is_none_or(|e| e != "pub"))
            .filter(|p| std::fs::metadata(p).is_ok_and(|m| m.len() < 64 * 1024))
            .filter_map(|p| read_key(&p))
            .collect();
        keys.sort_by(|a, b| a.name.cmp(&b.name));
        keys
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct Identity {
    user: String,
    host: String,
}

/// User and computer name, for the default key comment
#[tauri::command]
pub fn local_identity() -> Identity {
    let env = |names: &[&str]| names.iter().find_map(|n| std::env::var(n).ok()).unwrap_or_default();
    Identity { user: env(&["USERNAME", "USER"]), host: env(&["COMPUTERNAME", "HOSTNAME"]).to_lowercase() }
}

/// Creates ~/.ssh/<name> and <name>.pub. Never overwrites an existing key.
#[tauri::command]
pub async fn ssh_keygen(name: String, algorithm: String, passphrase: String, comment: String) -> Result<KeyInfo, String> {
    let name = name.trim().to_string();
    if name.is_empty() || name.contains(['/', '\\']) || name.starts_with('.') {
        return Err("Bad key file name".into());
    }
    let dir = ssh_dir()?;
    let path = dir.join(&name);
    let pub_path = dir.join(format!("{name}.pub"));
    if path.exists() || pub_path.exists() {
        return Err(format!("{} already exists", path.display()));
    }
    let algorithm = match algorithm.as_str() {
        "ed25519" => Algorithm::Ed25519,
        "ecdsa" => Algorithm::Ecdsa { curve: EcdsaCurve::NistP256 },
        "rsa" => Algorithm::Rsa { hash: None },
        other => return Err(format!("Unknown key type {other}")),
    };
    tokio::task::spawn_blocking(move || {
        let mut rng = rand::rng();
        let mut key = PrivateKey::random(&mut rng, algorithm).map_err(|e| e.to_string())?;
        key.set_comment(comment.trim());
        let public = key.public_key().clone();
        if !passphrase.is_empty() {
            key = key.encrypt(&mut rng, passphrase.as_bytes()).map_err(|e| e.to_string())?;
        }
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        key.write_openssh_file(&path, LineEnding::LF).map_err(|e| e.to_string())?;
        public.write_openssh_file(&pub_path).map_err(|e| e.to_string())?;
        Ok(public_info(&path, &public, !passphrase.is_empty(), false))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Appends the key to ~/.ssh/authorized_keys on the server of an open SSH or
/// SFTP tab, unless it is there already. Returns false if it was.
#[tauri::command]
pub async fn ssh_install_key(
    tab_id: String,
    public_key: String,
    ssh_state: State<'_, SshState>,
    sftp_state: State<'_, SftpState>,
) -> Result<bool, String> {
    // Re-encode: validates the key and gives one clean line to put in quotes
    let mut key = PublicKey::from_openssh(public_key.trim()).map_err(|e| format!("Not a public key: {e}"))?;
    let comment = key.comment().to_string().replace(['\'', '\n', '\r'], "");
    key.set_comment(comment);
    let line = key.to_openssh().map_err(|e: ssh_key::Error| e.to_string())?;
    let script = format!(
        "umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && \
         if grep -qF '{body}' ~/.ssh/authorized_keys; then echo present; \
         else printf '%s\\n' '{line}' >> ~/.ssh/authorized_keys && echo added; fi",
        // Match on the key itself: the comment may differ
        body = line.split_whitespace().take(2).collect::<Vec<_>>().join(" "),
    );
    let out = crate::ssh_exec(tab_id, script, ssh_state, sftp_state).await?;
    match out.trim() {
        "added" => Ok(true),
        "present" => Ok(false),
        other => Err(format!("Unexpected answer from the server: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_keys_round_trip() {
        let mut rng = rand::rng();
        let mut key = PrivateKey::random(&mut rng, Algorithm::Ed25519).unwrap();
        key.set_comment("me@pc");
        let text = key.encrypt(&mut rng, b"secret").unwrap().to_openssh(LineEnding::LF).unwrap();
        let dir = std::env::temp_dir().join(format!("parsec-keytest-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("id_test");
        std::fs::write(&path, text.as_bytes()).unwrap();
        // An encrypted key keeps its comment in the encrypted part: it comes from the .pub
        assert_eq!(read_key(&path).unwrap().comment, "");
        key.public_key().write_openssh_file(&dir.join("id_test.pub")).unwrap();

        let info = read_key(&path).unwrap();
        assert!(info.encrypted);
        assert_eq!(info.algorithm, "ssh-ed25519");
        assert_eq!(info.comment, "me@pc");
        assert!(info.fingerprint.starts_with("SHA256:"));
        assert_eq!(info.public_key, key.public_key().to_openssh().unwrap());
        // and our login code can open it with the passphrase
        assert!(russh::keys::decode_secret_key(&text, Some("secret")).is_ok());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
