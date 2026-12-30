//! Local configuration history. Encrypt the whole document, including free-form macro text.
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
};
use serde_json::Value;
use std::{
    fs,
    path::Path,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

const LIMIT: usize = 10;
const FORMAT: &[u8] = b"parsec-config-v1";
static LOCK: Mutex<()> = Mutex::new(());

fn key(create: bool) -> anyhow::Result<Vec<u8>> {
    let entry = keyring::Entry::new("com.parsec.app", "config-backups-v1")?;
    load_key(&entry, create)
}

fn load_key(entry: &keyring::Entry, create: bool) -> anyhow::Result<Vec<u8>> {
    match entry.get_secret() {
        Ok(bytes) => Ok(bytes),
        Err(keyring::Error::NoEntry) if create => {
            let mut bytes = vec![0; 32];
            SystemRandom::new()
                .fill(&mut bytes)
                .map_err(|_| anyhow::anyhow!("Random source unavailable"))?;
            entry.set_secret(&bytes)?;
            anyhow::ensure!(entry.get_secret()? == bytes, "Cannot verify backup key");
            Ok(bytes)
        }
        Err(e) => Err(e.into()),
    }
}

fn cipher(bytes: &[u8]) -> anyhow::Result<aead::LessSafeKey> {
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, bytes)
        .map_err(|_| anyhow::anyhow!("Invalid backup key"))?;
    Ok(aead::LessSafeKey::new(key))
}

fn list(dir: &Path) -> anyhow::Result<Vec<u64>> {
    let mut ids = Vec::new();
    if !dir.try_exists()? {
        return Ok(ids);
    }
    for file in fs::read_dir(dir)? {
        let file = file?;
        let name = file.file_name();
        if let Some(id) = name
            .to_str()
            .and_then(|s| s.strip_suffix(".bak"))
            .and_then(|s| s.parse::<u64>().ok())
        {
            if name == std::ffi::OsStr::new(&format!("{id}.bak")) && file.file_type()?.is_file() {
                ids.push(id);
            }
        }
    }
    ids.sort_unstable_by(|a, b| b.cmp(a));
    Ok(ids)
}

fn read(dir: &Path, id: u64, key: &[u8]) -> anyhow::Result<Value> {
    let mut file = fs::read(dir.join(format!("{id}.bak")))?;
    anyhow::ensure!(file.len() >= 12, "Incomplete backup");
    let (nonce, body) = file.split_at_mut(12);
    let nonce = aead::Nonce::try_assume_unique_for_key(nonce).unwrap();
    let data = cipher(key)?
        .open_in_place(nonce, aead::Aad::from(FORMAT), body)
        .map_err(|_| anyhow::anyhow!("Backup authentication failed"))?;
    Ok(serde_json::from_slice(data)?)
}

fn save(dir: &Path, data: Value, key: &[u8]) -> anyhow::Result<u64> {
    fs::create_dir_all(dir)?;
    let ids = list(dir)?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
    let mut id = now;
    if let Some(&last) = ids.first() {
        if read(dir, last, key).is_ok_and(|v| v == data) {
            return Ok(last);
        }
        id = now.max(
            last.checked_add(1)
                .ok_or_else(|| anyhow::anyhow!("Invalid timestamp"))?,
        );
    }
    let mut nonce = [0; 12];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| anyhow::anyhow!("Random source unavailable"))?;
    let mut body = serde_json::to_vec(&data)?;
    cipher(key)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(FORMAT),
            &mut body,
        )
        .map_err(|_| anyhow::anyhow!("Backup encryption failed"))?;
    let tmp = dir.join(format!("{id}.tmp"));
    fs::write(&tmp, [&nonce[..], &body].concat())?;
    fs::rename(tmp, dir.join(format!("{id}.bak")))?;
    for old in ids.iter().skip(LIMIT - 1) {
        fs::remove_file(dir.join(format!("{old}.bak")))?;
    }
    Ok(id)
}

async fn run<T: Send + 'static>(
    app: AppHandle,
    task: impl FnOnce(&Path) -> anyhow::Result<T> + Send + 'static,
) -> Result<T, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("backups");
    tokio::task::spawn_blocking(move || {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        task(&dir).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn backups_list(app: AppHandle) -> Result<Vec<u64>, String> {
    run(app, list).await
}

#[tauri::command]
pub async fn backup_save(app: AppHandle, data: Value) -> Result<u64, String> {
    run(app, move |dir| {
        save(dir, data, &key(list(dir)?.is_empty())?)
    })
    .await
}

#[tauri::command]
pub async fn backup_read(app: AppHandle, id: u64) -> Result<Value, String> {
    run(app, move |dir| read(dir, id, &key(false)?)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restore_separate_profile_after_session_deletion() -> anyhow::Result<()> {
        use crate::secrets::{extract, inject, SecretCache};
        use serde_json::json;

        let id = format!("parsec-profile-{}", rand::random::<u64>());
        let profile = std::env::temp_dir().join(&id);
        let dir = profile.join("backups");
        let entry = keyring::Entry::new("com.parsec.app", &id)?;
        let cache = SecretCache::default();
        let result = (|| -> anyhow::Result<()> {
            let original = json!({
                "version": 1,
                "groups": [{"id":"lab","sessions":[{"id":id,"password":"test-password"}]}],
                "macros": [{"id":"task","sessionId":id,"text":"uptime"}],
                "preferences": {"parsec.settings":"{\"fontSize\":17}"}
            });
            let mut groups = original["groups"].clone();
            extract(&mut groups, &cache);
            assert!(groups[0]["sessions"][0].get("password").is_none());
            let stamp = save(&dir, original.clone(), &load_key(&entry, true)?)?;
            extract(&mut json!([]), &cache);
            let restored = read(&dir, stamp, &load_key(&entry, false)?)?;
            assert_eq!(restored, original);

            let sessions = profile.join("sessions.json");
            let mut groups = restored["groups"].clone();
            extract(&mut groups, &cache);
            crate::write_json_file(&sessions, &groups).map_err(anyhow::Error::msg)?;
            let mut loaded: Value = serde_json::from_slice(&fs::read(sessions)?)?;
            assert!(loaded[0]["sessions"][0].get("password").is_none());
            inject(&mut loaded, &SecretCache::default());
            assert_eq!(loaded, original["groups"]);
            Ok(())
        })();
        extract(&mut json!([]), &cache);
        let _ = entry.delete_credential();
        if profile.exists() {
            fs::remove_dir_all(profile)?;
        }
        result
    }

    #[test]
    fn encrypted_history() -> anyhow::Result<()> {
        let dir = std::env::temp_dir().join(format!("parsec-test-{}", rand::random::<u64>()));
        let key = [7; 32];
        let data = serde_json::json!({"groups":[{"children":[{"sessions":[{"password":"secret-session","rdpOptions":{"gatewayPassword":"secret-gateway"}}]}]}],"macros":[{"text":"secret-token"}]});
        let id = save(&dir, data.clone(), &key)?;
        assert_eq!(id, save(&dir, data.clone(), &key)?);
        assert_eq!(read(&dir, id, &key)?, data);
        assert!(read(&dir, id, &[8; 32]).is_err());
        let path = dir.join(format!("{id}.bak"));
        let mut bytes = fs::read(&path)?;
        assert!(!String::from_utf8_lossy(&bytes).contains("secret-"));
        bytes[13] ^= 1;
        fs::write(path, bytes)?;
        assert!(read(&dir, id, &key).is_err());
        for i in 0..LIMIT {
            save(&dir, i.into(), &key)?;
        }
        let ids = list(&dir)?;
        assert_eq!(ids.len(), LIMIT);
        assert_eq!(read(&dir, ids[0], &key)?, Value::from(LIMIT - 1));
        assert!(!ids.contains(&id));
        fs::remove_dir_all(dir)?;
        Ok(())
    }
}
