# Using Parsec 0.3.0

## Connections and panes

Press **Ctrl+P** to find a session or **Ctrl+Shift+P** to search commands. Duplicate a connection to work independently on the same host. Split a tab horizontally or vertically, then drag the divider to adjust the panes. Enable tab restoration in connection settings to reopen saved sessions and their layout at startup.

When a connection drops, use the countdown to reconnect immediately or cancel the retry. Closing a tab stops its retries. You can set the retry limit in connection settings.

## Remote files

Select a remote file and press **F3** to preview text or an image. Press **F4** to edit UTF-8 text up to 2 MiB. **Ctrl+S** checks the server copy before writing. If the file changed, review the server version before replacing it. After a network error, keep the editor open and save a local copy. The server may have received the write even if its acknowledgement was lost.

## Linux monitoring

Click the status bar metrics for the active SSH or SFTP connection. The overview shows CPU, memory, network and disk activity. In Processes, check the host, PID and user before confirming a termination request. The server account needs permission to send SIGTERM.

## Backups and updates

Open **Settings → Backups** and choose a date. Restoring replaces saved sessions and passwords, macros, preferences, themes and bookmarks. Save your edits first. Connections close when the window reloads.

Parsec keeps up to ten local AES-256-GCM encrypted versions in the `backups` folder next to `sessions.json`. Deleted credentials can remain in older versions. The key stays in the system credential store. Losing it makes the backups unreadable. SSH key files and open tabs are excluded.

Before installing an update, save remote edits and finish active transfers. The installer will restart Parsec.
