//! Local file helpers for the file managers: drive list, folder walk for
//! recursive uploads, opening files in local programs and watching the
//! temporary copies of remote files being edited. Plus the working directory
//! of a terminal's shell, for the sidebar's "follow terminal folder".

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::{SftpState, SshState};

/// Environment variable set on every SSH shell channel, value = tab id.
/// `LC_*` because that's what Debian/Ubuntu's sshd passes through by default.
pub const TAB_ENV: &str = "LC_PARSEC_TAB";

// ─── Drives ───────────────────────────────────────────────────────────────────

/// Roots of the local file systems: `C:\`, `D:\`… on Windows, `/` elsewhere.
#[tauri::command]
pub async fn local_drives() -> Result<Vec<String>, String> {
    #[cfg(windows)]
    {
        tokio::task::spawn_blocking(|| {
            ('A'..='Z')
                .map(|c| format!("{c}:\\"))
                .filter(|root| Path::new(root).exists())
                .collect()
        })
        .await
        .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    Ok(vec!["/".to_string()])
}

// ─── Walk ─────────────────────────────────────────────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WalkEntry {
    path: String,
    /// Path relative to the walked item's parent, `/`-separated, starting with
    /// the item's own name — ready to append to a remote folder
    rel: String,
    is_dir: bool,
    size: u64,
}

const WALK_LIMIT: usize = 100_000;

/// The item itself and, for a folder, everything inside it (folders before
/// their contents). Symlinked folders are not followed: they may loop.
#[tauri::command]
pub async fn local_walk(path: String) -> Result<Vec<WalkEntry>, String> {
    tokio::task::spawn_blocking(move || {
        let root = PathBuf::from(&path);
        let name = root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .ok_or_else(|| format!("Can't upload {path}"))?;
        let mut out = Vec::new();
        walk(&root, name, &mut out)?;
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn walk(path: &Path, rel: String, out: &mut Vec<WalkEntry>) -> Result<(), String> {
    if out.len() >= WALK_LIMIT {
        return Err(format!("Too many files (over {WALK_LIMIT})"));
    }
    let link = std::fs::symlink_metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let meta = std::fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let is_dir = meta.is_dir();
    out.push(WalkEntry {
        path: path.to_string_lossy().into_owned(),
        rel: rel.clone(),
        is_dir,
        size: if is_dir { 0 } else { meta.len() },
    });
    if is_dir && !link.file_type().is_symlink() {
        let mut children: Vec<_> = std::fs::read_dir(path)
            .map_err(|e| format!("{}: {e}", path.display()))?
            .filter_map(Result::ok)
            .collect();
        children.sort_by_key(|c| c.file_name());
        for child in children {
            let name = child.file_name().to_string_lossy().into_owned();
            walk(&child.path(), format!("{rel}/{name}"), out)?;
        }
    }
    Ok(())
}

// ─── Opening and editing ──────────────────────────────────────────────────────

/// A fresh temporary path for a local copy of a remote file. Each copy gets
/// its own folder, so the file keeps its name (editors pick the syntax by it).
#[tauri::command]
pub fn edit_temp_path(name: String) -> Result<String, String> {
    let name = Path::new(&name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|n| !n.is_empty())
        .ok_or("Bad file name")?;
    let stamp = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let base = std::env::temp_dir().join("parsec-edit");
    prune_old_copies(&base);
    let dir = base.join(format!("{stamp:x}"));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(name).to_string_lossy().into_owned())
}

const COPY_MAX_AGE: Duration = Duration::from_secs(7 * 24 * 3600);

/// Removes copies from earlier edits that haven't been touched for a week.
fn prune_old_copies(base: &Path) {
    let Ok(dirs) = std::fs::read_dir(base) else { return };
    for dir in dirs.filter_map(Result::ok) {
        let old = dir
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > COPY_MAX_AGE);
        if old {
            let _ = std::fs::remove_dir_all(dir.path());
        }
    }
}

/// Opens a file or folder with its default program.
#[tauri::command]
pub fn open_local(path: String) -> Result<(), String> {
    #[cfg(windows)]
    let mut cmd = std::process::Command::new("explorer.exe");
    #[cfg(target_os = "macos")]
    let mut cmd = std::process::Command::new("open");
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = std::process::Command::new("xdg-open");
    cmd.arg(&path).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Opens a file in the user's editor, or in the system's plain text editor
/// when none is set (files like `.bashrc` have no associated program).
#[tauri::command]
pub fn open_in_editor(path: String, editor: Option<String>) -> Result<(), String> {
    let editor = editor.map(|e| e.trim().to_string()).filter(|e| !e.is_empty());
    let mut cmd = match editor {
        Some(editor) => std::process::Command::new(editor),
        #[cfg(windows)]
        None => std::process::Command::new("notepad.exe"),
        #[cfg(target_os = "macos")]
        None => {
            let mut c = std::process::Command::new("open");
            c.arg("-t");
            c
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        None => std::process::Command::new("xdg-open"),
    };
    cmd.arg(&path).spawn().map(|_| ()).map_err(|e| format!("Failed to start the editor: {e}"))
}

// ─── Watching edited copies ───────────────────────────────────────────────────

#[derive(Default)]
pub struct WatchState(Arc<Mutex<HashSet<String>>>);

const WATCH_INTERVAL: Duration = Duration::from_millis(700);

fn stamp(path: &str) -> Option<(SystemTime, u64)> {
    let meta = std::fs::metadata(path).ok()?;
    Some((meta.modified().ok()?, meta.len()))
}

/// Emits `local_file_changed` (payload: the path) each time the file is saved.
/// A change is reported once the file stops changing, so an editor writing it
/// in several steps produces one event.
#[tauri::command]
pub fn watch_local_file(app: AppHandle, path: String, state: State<'_, WatchState>) {
    if !state.0.lock().unwrap().insert(path.clone()) {
        return;
    }
    let watched = state.0.clone();
    // Sync commands run on the main thread, outside the tokio runtime
    tauri::async_runtime::spawn(async move {
        let mut last = stamp(&path);
        let mut pending = false;
        loop {
            tokio::time::sleep(WATCH_INTERVAL).await;
            if !watched.lock().unwrap().contains(&path) {
                break;
            }
            let now = stamp(&path);
            if now != last {
                last = now;
                pending = true;
            } else if pending && now.is_some() {
                pending = false;
                let _ = app.emit("local_file_changed", &path);
            }
        }
    });
}

/// Stops watching. The copy stays: the editor may still hold unsaved changes
/// (old copies are cleaned up by `edit_temp_path`).
#[tauri::command]
pub fn unwatch_local_file(path: String, state: State<'_, WatchState>) {
    state.0.lock().unwrap().remove(&path);
}

// ─── Session logs ─────────────────────────────────────────────────────────────

/// Documents\Parsec\Logs (or ~/Documents/Parsec/Logs)
#[tauri::command]
pub fn log_default_dir(app: AppHandle) -> Result<String, String> {
    use tauri::Manager;
    let docs = app.path().document_dir().map_err(|e| e.to_string())?;
    Ok(docs.join("Parsec").join("Logs").to_string_lossy().into_owned())
}

/// Creates an empty log file `name` in `dir` (a name taken gets " (2)"…) and returns its path.
#[tauri::command]
pub fn log_open(dir: String, name: String) -> Result<String, String> {
    let dir = PathBuf::from(dir);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Can't create {}: {e}", dir.display()))?;
    // Session names may contain characters Windows doesn't allow in file names
    let safe: String = name
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c })
        .collect();
    let safe = safe.trim().trim_end_matches('.');
    for n in 1..1000 {
        let file = if n == 1 { format!("{safe}.log") } else { format!("{safe} ({n}).log") };
        let path = dir.join(file);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(_) => return Ok(path.to_string_lossy().into_owned()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Can't create {}: {e}", path.display())),
        }
    }
    Err("Too many logs with the same name".into())
}

#[tauri::command]
pub async fn log_append(path: String, text: String) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let mut file = tokio::fs::OpenOptions::new()
        .append(true)
        .open(&path)
        .await
        .map_err(|e| format!("Can't write {path}: {e}"))?;
    file.write_all(text.as_bytes()).await.map_err(|e| e.to_string())
}

// ─── Terminal working directory ───────────────────────────────────────────────

const SHELLS: &str = "bash|zsh|sh|dash|ksh|mksh|ash|fish|tcsh|csh";

/// Current folder of the shell in an SSH terminal tab, read from /proc over a
/// separate exec channel (nothing is typed into the terminal).
///
/// The shell is found by the TAB_ENV marker; the innermost shell wins, so a
/// nested `bash` is followed too. Servers that drop the variable fall back to
/// the user's only interactive shell — with several terminals open there is
/// no telling them apart, and the answer is None.
#[tauri::command]
pub async fn terminal_cwd(
    tab_id: String,
    ssh_state: State<'_, SshState>,
    sftp_state: State<'_, SftpState>,
) -> Result<Option<String>, String> {
    if !tab_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("Bad tab id".into());
    }
    let script = format!(
        "m=$(for f in $(grep -lsxz '{TAB_ENV}={tab_id}' /proc/[0-9]*/environ); do d=${{f%/environ}}; \
           case $(cat $d/comm 2>/dev/null) in {SHELLS}) c=$(readlink $d/cwd) && echo \"M ${{d#/proc/}} $c\";; esac; done); \
         if [ -n \"$m\" ]; then echo \"$m\"; else \
           for d in /proc/[0-9]*; do [ -O $d ] || continue; \
             case $(cat $d/comm 2>/dev/null) in {SHELLS}) t=$(readlink $d/fd/0) && case $t in /dev/pts/*) \
               c=$(readlink $d/cwd) && echo \"F ${{d#/proc/}} $t $c\";; esac;; esac; done; \
         fi; true"
    );
    let out = crate::ssh_exec(tab_id, script, ssh_state, sftp_state).await?;
    Ok(pick_cwd(&out))
}

fn pick_cwd(out: &str) -> Option<String> {
    let mut marked: Vec<(u64, &str)> = Vec::new();
    let mut fallback: Vec<(u64, &str, &str)> = Vec::new();
    for line in out.lines() {
        let mut parts = line.splitn(2, ' ');
        let kind = parts.next()?;
        let rest = parts.next().unwrap_or("");
        match kind {
            "M" => {
                if let Some((pid, cwd)) = rest.split_once(' ') {
                    if let Ok(pid) = pid.parse() {
                        marked.push((pid, cwd));
                    }
                }
            }
            "F" => {
                let mut f = rest.splitn(3, ' ');
                if let (Some(pid), Some(tty), Some(cwd)) = (f.next(), f.next(), f.next()) {
                    if let Ok(pid) = pid.parse() {
                        fallback.push((pid, tty, cwd));
                    }
                }
            }
            _ => {}
        }
    }
    if let Some((_, cwd)) = marked.iter().max_by_key(|(pid, _)| *pid) {
        return Some(cwd.to_string());
    }
    let ttys: HashSet<&str> = fallback.iter().map(|(_, tty, _)| *tty).collect();
    if ttys.len() == 1 {
        return fallback.iter().max_by_key(|(pid, ..)| *pid).map(|(.., cwd)| cwd.to_string());
    }
    None
}

#[cfg(test)]
mod tests {
    use super::pick_cwd;

    #[test]
    fn innermost_marked_shell_wins() {
        let out = "M 100 /root\nM 250 /var/log dir\nM 120 /tmp\n";
        assert_eq!(pick_cwd(out).as_deref(), Some("/var/log dir"));
    }

    #[test]
    fn fallback_only_with_a_single_terminal() {
        assert_eq!(pick_cwd("F 10 /dev/pts/0 /home/a\nF 12 /dev/pts/0 /etc\n").as_deref(), Some("/etc"));
        assert_eq!(pick_cwd("F 10 /dev/pts/0 /home/a\nF 12 /dev/pts/1 /etc\n"), None);
        assert_eq!(pick_cwd(""), None);
    }
}
