//! Session secrets live in the OS credential store (Windows Credential Manager,
//! macOS Keychain, Secret Service), never in sessions.json.
//!
//! The frontend keeps working with plain `password` fields: secrets are injected
//! into the JSON on load and stripped out of it on save.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use serde_json::Value;

const SERVICE: &str = "com.parsec.app";

/// Secret fields of a session object: (account suffix, JSON path).
const SECRET_FIELDS: &[(&str, &[&str])] = &[
    ("password", &["password"]),
    ("gateway-password", &["rdpOptions", "gatewayPassword"]),
];

/// Values known to be in the credential store, keyed by account name. Lets saves
/// skip unchanged secrets, and delete only entries we know exist — a store that
/// failed to read on load must not lead to wiping the user's passwords.
#[derive(Default, Clone)]
pub struct SecretCache(pub Arc<Mutex<HashMap<String, String>>>);

fn account(session_id: &str, kind: &str) -> String {
    format!("session/{session_id}/{kind}")
}

fn entry(account: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, account)
}

fn delete_entry(account: &str) {
    match entry(account).and_then(|e| e.delete_credential()) {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        Err(e) => eprintln!("Failed to delete credential {account}: {e}"),
    }
}

fn get_path<'a>(obj: &'a Value, path: &[&str]) -> Option<&'a str> {
    let mut v = obj;
    for p in path {
        v = v.get(p)?;
    }
    v.as_str().filter(|s| !s.is_empty())
}

fn set_path(obj: &mut Value, path: &[&str], value: String) {
    let Some((last, parents)) = path.split_last() else { return };
    let mut v = obj;
    for p in parents {
        if !v.get(p).is_some_and(Value::is_object) {
            v[*p] = Value::Object(Default::default());
        }
        v = &mut v[*p];
    }
    v[*last] = Value::String(value);
}

fn remove_path(obj: &mut Value, path: &[&str]) {
    let Some((last, parents)) = path.split_last() else { return };
    let mut v = obj;
    for p in parents {
        match v.get_mut(p) {
            Some(next) => v = next,
            None => return,
        }
    }
    if let Some(map) = v.as_object_mut() {
        map.remove(*last);
    }
}

/// Calls `f` for every session in the (recursive) group tree.
fn for_each_session(groups: &mut Value, f: &mut dyn FnMut(&mut Value)) {
    let Some(list) = groups.as_array_mut() else { return };
    for group in list {
        if let Some(sessions) = group.get_mut("sessions").and_then(Value::as_array_mut) {
            for s in sessions {
                f(s);
            }
        }
        if let Some(children) = group.get_mut("children") {
            for_each_session(children, f);
        }
    }
}

fn session_id(s: &Value) -> Option<String> {
    s.get("id").and_then(Value::as_str).map(str::to_owned)
}

/// Fills secrets from the credential store into freshly loaded sessions.
/// Plaintext secrets left in the file by older versions are moved into the store;
/// returns true when that happened and the file should be rewritten without them.
pub fn inject(data: &mut Value, cache: &SecretCache) -> bool {
    let mut cache = cache.0.lock().unwrap_or_else(|e| e.into_inner());
    let mut migrated = false;

    for_each_session(data, &mut |s| {
        let Some(id) = session_id(s) else { return };
        for (kind, path) in SECRET_FIELDS {
            let acc = account(&id, kind);

            if let Some(plain) = get_path(s, path).map(str::to_owned) {
                match entry(&acc).and_then(|e| e.set_password(&plain)) {
                    Ok(()) => {
                        cache.insert(acc, plain);
                        migrated = true;
                    }
                    Err(e) => eprintln!("Failed to move {acc} to the credential store: {e}"),
                }
                continue;
            }

            match entry(&acc).and_then(|e| e.get_password()) {
                Ok(secret) => {
                    set_path(s, path, secret.clone());
                    cache.insert(acc, secret);
                }
                Err(keyring::Error::NoEntry) => {}
                Err(e) => eprintln!("Failed to read {acc} from the credential store: {e}"),
            }
        }
    });

    migrated
}

/// Moves secrets out of the sessions into the credential store before the file is
/// written. A secret stays in the file only if the store rejects it, so it is never lost.
/// Also deletes stored secrets of sessions that were removed or had them cleared.
pub fn extract(data: &mut Value, cache: &SecretCache) {
    let mut cache = cache.0.lock().unwrap_or_else(|e| e.into_inner());
    let mut seen: HashSet<String> = HashSet::new();

    for_each_session(data, &mut |s| {
        let Some(id) = session_id(s) else { return };
        for (kind, path) in SECRET_FIELDS {
            let acc = account(&id, kind);
            seen.insert(acc.clone());

            match get_path(s, path).map(str::to_owned) {
                Some(secret) => {
                    let stored = cache.get(&acc) == Some(&secret)
                        || match entry(&acc).and_then(|e| e.set_password(&secret)) {
                            Ok(()) => {
                                cache.insert(acc.clone(), secret);
                                true
                            }
                            Err(e) => {
                                eprintln!("Failed to save {acc} to the credential store: {e}");
                                false
                            }
                        };
                    if stored {
                        remove_path(s, path);
                    }
                }
                None => {
                    // The user cleared the secret
                    if cache.remove(&acc).is_some() {
                        delete_entry(&acc);
                    }
                }
            }
        }
    });

    // Secrets of deleted sessions
    let orphans: Vec<String> = cache.keys().filter(|k| !seen.contains(*k)).cloned().collect();
    for acc in orphans {
        cache.remove(&acc);
        delete_entry(&acc);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn stored(acc: &str) -> Option<String> {
        entry(acc).and_then(|e| e.get_password()).ok()
    }

    /// Runs against the real OS credential store with throwaway session ids.
    #[test]
    fn migrate_save_clear_and_delete() {
        let id = format!("parsec-test-{}", std::process::id());
        let pwd_acc = account(&id, "password");
        let gw_acc = account(&id, "gateway-password");

        // Legacy file with plaintext secrets, nested in a subgroup
        let mut data = json!([{ "id": "g", "sessions": [], "children": [{ "id": "c", "sessions": [
            { "id": id, "password": "s3cret", "rdpOptions": { "gatewayPassword": "gw", "domain": "D" } }
        ]}]}]);
        let cache = SecretCache::default();

        assert!(inject(&mut data, &cache), "plaintext must be migrated");
        assert_eq!(stored(&pwd_acc).as_deref(), Some("s3cret"));
        assert_eq!(stored(&gw_acc).as_deref(), Some("gw"));
        let s = &data[0]["children"][0]["sessions"][0];
        assert_eq!(s["password"], "s3cret", "frontend still gets the password");

        // Save strips secrets from the file but keeps other fields
        let mut saved = data.clone();
        extract(&mut saved, &cache);
        let s = &saved[0]["children"][0]["sessions"][0];
        assert!(s.get("password").is_none());
        assert!(s["rdpOptions"].get("gatewayPassword").is_none());
        assert_eq!(s["rdpOptions"]["domain"], "D");

        // Fresh start: secrets come back from the store
        let mut reloaded = saved.clone();
        let cache = SecretCache::default();
        assert!(!inject(&mut reloaded, &cache));
        let s = &reloaded[0]["children"][0]["sessions"][0];
        assert_eq!(s["password"], "s3cret");
        assert_eq!(s["rdpOptions"]["gatewayPassword"], "gw");

        // Clearing the password deletes it, the gateway one stays
        let mut edited = reloaded.clone();
        edited[0]["children"][0]["sessions"][0]["password"] = json!("");
        extract(&mut edited, &cache);
        assert_eq!(stored(&pwd_acc), None);
        assert_eq!(stored(&gw_acc).as_deref(), Some("gw"));

        // Deleting the session removes its remaining secrets
        let mut gone = json!([{ "id": "g", "sessions": [] }]);
        extract(&mut gone, &cache);
        assert_eq!(stored(&gw_acc), None);
    }
}
