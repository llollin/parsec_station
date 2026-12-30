import type { HelpPage } from './types'

const pages: HelpPage[] = [
  {
    id: 'start',
    title: 'Getting started',
    blocks: [
      {
        title: 'First connection',
        html: `<ul>
<li>Click <strong>+</strong> on the tab bar and choose a saved or new session. To create a session you can also press <kbd>Ctrl+Shift+T</kbd>.</li>
<li>Pick the connection type, enter the host, port and user. A saved password goes to the system password store, not to a file.</li>
<li><strong>Save &amp; Connect</strong> opens a tab right away, <strong>Save Only</strong> adds the session to the list.</li>
<li>A saved session opens with a double-click in the <strong>Sessions</strong> panel.</li>
</ul>`,
      },
      {
        title: 'Local terminal',
        html: `<p>The console button on the tab bar opens a command line of this computer (PowerShell, cmd, WSL, Git Bash — whatever the system has). To open a shell with particular arguments and in a particular folder, save it as a <strong>Shell</strong> session.</p>`,
      },
      {
        title: 'Start screen',
        html: `<p>While no tabs are open, the start screen shows buttons for every connection type, recent sessions and the main keyboard shortcuts.</p>`,
      },
    ],
  },
  {
    id: 'interface',
    title: 'Interface',
    blocks: [
      {
        title: 'Left bar',
        html: `<ul>
<li><strong>Sessions</strong> — saved connections, folders and favorites. The number on the icon is how many connections are open.</li>
<li>Search with Ctrl+P. Select sessions with Ctrl or Shift to move, color or star them together. In manual order, drag onto a session or the top or bottom edge of a sibling folder to reorder. Drop in the middle of a folder to move inside it. Right-click a folder for more actions.</li>
<li><strong>File Manager</strong> — files of the active tab’s server: SSH, SFTP or FTP.</li>
<li><strong>Macros</strong> — saved terminal commands.</li>
<li>At the bottom — <strong>SSH keys</strong>, <strong>Help</strong> and <strong>Settings</strong>.</li>
</ul>
<p>Clicking the active icon again hides the sidebar (<kbd>Ctrl+Shift+B</kbd>). Drag the sidebar edge to resize it; a double-click on the edge restores the default width.</p>`,
      },
      {
        title: 'Tabs',
        html: `<ul>
<li>Every connection is a tab; switch with <kbd>Ctrl+Tab</kbd> and <kbd>Ctrl+Shift+Tab</kbd>, close with <kbd>Ctrl+Shift+W</kbd>.</li>
<li>Switching tabs doesn’t drop connections: all tabs keep running in the background.</li>
<li>Use <strong>Duplicate active tab</strong> on the right to open an independent connection with the same settings.</li>
<li>Open the <strong>command palette</strong> with <kbd>Ctrl+Shift+P</kbd>. Type part of a command, select with the arrow keys and press Enter. Esc closes the palette. <kbd>Ctrl+P</kbd> still opens Quick Connect.</li>
<li>The split buttons create an independent copy of the connection on the right or below. Split again to nest panes. Drag a divider to resize or double-click it to restore equal sizes.</li>
<li>Click a pane or use <kbd>Ctrl+Alt+←</kbd> and <kbd>Ctrl+Alt+→</kbd> to focus it. Close active pane leaves the other connections open. Closing a tab closes all its panes. Restoring tabs preserves pane sizes and focus.</li>
<li>Parsec restores tab order and the active tab on startup. You can turn this off in connection settings. SFTP and FTP remember both folders separately for each tab when folder restoration is enabled.</li>
<li><strong>Tile</strong> on the tab bar shows every tab at once, in a grid.</li>
<li>In tiled mode you can turn on <strong>MultiExec</strong>: what you type in one terminal goes to every connected terminal.</li>
</ul>`,
      },
      {
        title: 'Status bar',
        html: `<ul>
<li>On the left — the number of connections and the type of the active tab.</li>
<li>For SSH and SFTP — the latency to the server (SSH round-trip time).</li>
<li>Click the active Linux server’s metrics in the status bar to open <strong>Server monitor</strong>. Overview shows per-core load, memory, network and disk rates, filesystem usage, OS, kernel and uptime. Hover over a chart to inspect a sample.</li>
<li>Parsec polls the active SSH or SFTP pane every 3 seconds and keeps up to 60 samples in memory. Switching connections resets the history. You can turn polling off in connection settings. Monitoring requires command execution and access to <code>/proc</code>.</li>
<li>In Processes, search by name, PID or user and click a column heading to sort. Automatic refresh runs every 5 seconds while this view is open and can be disabled. To end a process, check the server and PID in the confirmation dialog. Parsec verifies the start time and sends <code>SIGTERM</code> as the connected user. A process may handle this signal and keep running.</li>
</ul>`,
      },
    ],
  },
  {
    id: 'sessions',
    title: 'Sessions',
    blocks: [
      {
        title: 'Connection types',
        html: `<table>
<tr><td><strong>SSH</strong></td><td>A terminal on the server. Password or key, jump host, port forwarding, X11.</td></tr>
<tr><td><strong>SFTP</strong></td><td>A two-panel file manager over SSH.</td></tr>
<tr><td><strong>FTP / FTPS</strong></td><td>A file manager over FTP, including anonymous login and TLS encryption (explicit FTPS).</td></tr>
<tr><td><strong>RDP</strong></td><td>Windows Remote Desktop — in the built-in viewer or an external client.</td></tr>
<tr><td><strong>VNC</strong></td><td>Remote desktop over VNC, view-only too.</td></tr>
<tr><td><strong>Telnet</strong></td><td>A Telnet terminal — for network equipment and older systems.</td></tr>
<tr><td><strong>Serial</strong></td><td>A COM port: baud rate, data bits, parity, stop bits, flow control.</td></tr>
<tr><td><strong>Shell</strong></td><td>A local command line with a chosen program and start folder.</td></tr>
</table>`,
      },
      {
        title: 'Folders and favorites',
        html: `<ul>
<li>Sessions live in folders, and folders can be nested. A session’s folder is chosen in its settings; the <strong>+</strong> button of a folder creates a session right in it.</li>
<li>The star on a session adds it to <strong>Favorites</strong>, a folder that is always on top.</li>
<li>Above the list — search and the order: manual, by name, recently used, by host; grouping — by folders, by connection type, or none.</li>
<li>The session menu has edit, <strong>duplicate</strong> and delete. An SSH session can also be opened in the file manager (SFTP) from there, and an SFTP session in a terminal.</li>
</ul>`,
      },
      {
        title: 'Import and export',
        html: `<ul>
<li>The buttons above the session list export sessions and macros to a Parsec file (JSON) and import them back.</li>
<li>Saved passwords can be included in an export: they are encrypted with a password you choose and asked for on import.</li>
<li>Import reads <strong>MobaXterm</strong> session files (<code>.mxtsessions</code>). MobaXterm passwords are not carried over.</li>
<li>Duplicate sessions (same type, host, port and user) are skipped on import; if the file has a password and the existing session doesn’t, the password is added.</li>
</ul>`,
      },
      {
        title: 'Jump host and port forwarding',
        html: `<ul>
<li><strong>Jump Host</strong> — connect through another saved SSH session, like <code>ssh -J</code>.</li>
<li><strong>Local</strong> forwarding: a port on this computer reaches host:port from the server — like <code>ssh -L</code>.</li>
<li><strong>Remote</strong>: a port on the server reaches host:port on this computer — like <code>ssh -R</code>.</li>
<li><strong>SOCKS</strong>: a SOCKS5 proxy on this computer that goes out through the server — like <code>ssh -D</code>.</li>
</ul>`,
      },
      {
        title: 'X11 forwarding',
        html: `<p>Graphical programs of the server open in windows on this computer. It needs a running X server (VcXsrv, Xming, X410) that accepts local clients; its display (usually <code>localhost:0</code>) is set in Settings. Turn X11 on in the SSH session settings.</p>`,
      },
    ],
  },
  {
    id: 'terminal',
    title: 'Terminal',
    blocks: [
      {
        title: 'Working with text',
        html: `<ul>
<li>Copy the selection and paste from the clipboard with the buttons on the terminal toolbar; pasting also works with <kbd>Ctrl+V</kbd>. Settings can turn on copy-on-select, like in PuTTY.</li>
<li>Find in the output — <kbd>Ctrl+Shift+F</kbd>: <kbd>Enter</kbd> for the next match, <kbd>Shift+Enter</kbd> for the previous one, with a match-case option.</li>
<li>The toolbar buttons change the font size; the font, cursor and scrollback are in Settings.</li>
<li>Links in the output open with a click.</li>
</ul>`,
      },
      {
        title: 'Output highlighting',
        html: `<p>Like MobaXterm, Parsec highlights IP addresses, links, errors, warnings and success messages in the output. Text a program has already colored and full-screen programs (mc, vim, htop) are left alone. Can be turned off in Settings.</p>`,
      },
      {
        title: 'Dropped connections',
        html: `<p>When a connection drops, Parsec reconnects by itself: the number of attempts is set in Settings, and the error screen has a button to reconnect right away. SSH keepalives help keep connections alive through NAT and firewalls.</p>
<p>With <strong>Return to the same folder after a reconnect</strong> on (Settings → Files, on by default), the reconnected tab goes back where it was: an SSH terminal types <code>cd</code> into the new shell, while SFTP and FTP restore both panels — remote and local. The setting can be turned off.</p>`,
      },
      {
        title: 'Session log',
        html: `<p>The record button on the terminal toolbar saves all output of the session to a text file. To record every session, turn logs on in Settings; the folder is chosen there too (Documents/Parsec/Logs by default).</p>`,
      },
      {
        title: 'Macros',
        html: `<p>A macro is a set of commands, one per line. It runs in the active terminal or in every connected one at once (after a confirmation). You can choose whether Enter is pressed after the last line.</p><p>Import .sh copies the script into the macro. Review the code and select sh or bash. Run it in a compatible shell. Use Link .sh to reload the current script and review it on every run. Only the saved snapshot is exported, without the local path or shortcut.</p><p>Enter a folder to group macros, select a session to limit where a macro can run and assign Ctrl+Alt+1…9. Shortcuts work even with the panel closed.</p><p>Enable Parameters and add <code>{{name}}</code> to a command. Enter its value when running and check the preview. Substitution is literal, so account for shell quoting and special characters.</p>`,
      },
    ],
  },
  {
    id: 'files',
    title: 'Files',
    blocks: [
      {
        title: 'Two-panel manager',
        html: `<p>SFTP and FTP sessions open in a two-panel manager: this computer on the left, the server on the right.</p>
<table>
<tr><td><kbd>F5</kbd></td><td>Copy the selection to the other panel</td></tr>
<tr><td><kbd>F2</kbd></td><td>Rename</td></tr>
<tr><td><kbd>F7</kbd></td><td>New folder</td></tr>
<tr><td><kbd>Delete</kbd></td><td>Delete (folders with all their contents)</td></tr>
<tr><td><kbd>Backspace</kbd></td><td>Go up</td></tr>
<tr><td><kbd>Enter</kbd></td><td>Open a folder</td></tr>
</table>`,
      },
      {
        title: 'Paths and bookmarks',
        html: `<p>Click a folder in the path bar to visit it. Use the pencil or <kbd>Ctrl+L</kbd> to edit the path. Navigate history with <kbd>Alt+←</kbd> and <kbd>Alt+→</kbd>. The star opens remote folder bookmarks. They are stored on this computer per host, port, protocol and user. SSH and SFTP share bookmarks.</p>`,
      },
      {
        title: 'Transfer queue',
        html: `<p>You can add jobs, change folders or switch tabs while copying. Each job keeps its original destination. Click the indicator at the bottom of the window to view all queues. Pausing takes effect after the current job. Closing a tab with pending transfers requires confirmation.</p>`,
      },
      {
        title: 'Synchronizing folders',
        html: `<p>Open both folders in SFTP or FTP. Click Synchronize and choose a direction. The comparison uses size and available modification times. File contents are not compared. New files are selected by default. Confirm replacements separately. Empty folders are copied, links and name conflicts are skipped. Destination-only files stay in place.</p>`,
      },
      {
        title: 'Selecting and dragging',
        html: `<ul>
<li>The right mouse button selects files like in Midnight Commander: a click marks a file, dragging marks several in a row. A right-click without moving opens the context menu.</li>
<li>Files and folders can be dragged between the panels, and from Explorer straight into the server panel.</li>
<li>A transfer can be cancelled with the button next to its progress bar.</li>
</ul>`,
      },
      {
        title: 'Editing files on the server',
        html: `<p>Select a remote file in SFTP, FTP or the sidebar. <kbd>F3</kbd> previews UTF-8 text up to 2 MiB and PNG, JPEG, GIF, WebP or BMP images up to 12 MiB. Choose <strong>Edit</strong> to start editing text.</p>
<p>Press <kbd>F4</kbd> or double-click to open text in the built-in editor with syntax highlighting. <kbd>Ctrl+S</kbd> saves to the server. If the contents have changed, inspect the server version, discard your edits and use that version, or explicitly overwrite it. If saving fails, your text remains in the editor. Retry or save a local copy.</p>
<p><strong>Open in external editor</strong> uses the program selected in Settings. External saves upload automatically without the built-in conflict check.</p>`,
      },
      {
        title: 'Permissions',
        html: `<p><strong>Permissions…</strong> in the menu of a server file changes its mode (chmod) with checkboxes or an octal number.</p>`,
      },
      {
        title: 'Files in the sidebar',
        html: `<p>The <strong>File Manager</strong> panel shows the server files of the active tab — an SSH terminal too. It can open by itself on connect and follow the terminal’s current folder: after <code>cd</code> in the terminal, the panel goes there as well. Both are configurable.</p>`,
      },
    ],
  },
  {
    id: 'desktop',
    title: 'RDP and VNC',
    blocks: [
      {
        title: 'Remote Desktop (RDP)',
        html: `<ul>
<li>By default RDP opens in Parsec’s built-in viewer, with a shared clipboard. A toolbar button sends <kbd>Ctrl+Alt+Del</kbd>.</li>
<li><strong>External client</strong> opens the connection in mstsc (Windows) or xfreerdp (Linux) — with drive, printer and audio redirection, full screen and console sessions.</li>
<li><strong>RD Gateway</strong> is supported: the gateway host, port and credentials are set in the session settings.</li>
<li>On the first connection Parsec shows the server key fingerprint and remembers it; if the key changes, you get a warning.</li>
</ul>`,
      },
      {
        title: 'VNC',
        html: `<p>VNC opens in the built-in viewer. The password is asked on connect when the server needs one. <strong>View only</strong> mode doesn’t send the mouse and keyboard to the server.</p>`,
      },
    ],
  },
  {
    id: 'security',
    title: 'Security and data',
    blocks: [
      {
        title: 'Passwords',
        html: `<p>Saved passwords are kept in the system password store (Windows Credential Manager, macOS Keychain, Secret Service on Linux), not in the sessions file. A password typed on connect and not saved lives only until the tab is closed.</p>`,
      },
      {
        title: 'Server keys',
        html: `<p>On the first connection to an SSH server Parsec shows its key fingerprint. Compare it with the one the server administrator gives you; an accepted key is written to <code>~/.ssh/known_hosts</code> and checked on every connection. If the server key has changed, the connection is refused.</p>`,
      },
      {
        title: 'SSH keys',
        html: `<ul>
<li>The <strong>SSH keys</strong> window lists the keys in <code>~/.ssh</code>, creates new ones (Ed25519, RSA, ECDSA) with or without a passphrase, and copies the public key.</li>
<li><strong>Install on the server</strong> adds the public key to <code>authorized_keys</code> on the server of an open SSH tab — like <code>ssh-copy-id</code>.</li>
<li>PuTTY keys (<code>.ppk</code>) work without converting.</li>
</ul>`,
      },
      {
        title: 'Where the data is',
        html: `<ul>
<li>Sessions and macros — <code>sessions.json</code> and <code>macros.json</code> in the app data folder (on Windows, <code>%APPDATA%\\com.parsec.app</code>).</li>
<li>Settings and appearance — in the app profile on this computer.</li>
<li>Parsec sends your sessions and passwords nowhere. It only connects to your servers and, when enabled, to GitHub Releases for an update.</li>
</ul>`,
      },
    ],
  },
  {
    id: 'appearance',
    title: 'Appearance',
    blocks: [
      {
        title: 'Color schemes',
        html: `<ul>
<li><strong>Settings → Appearance</strong> has the dark and light schemes, plus GitHub Dimmed, One Dark, Dracula, Nord, Monokai, Solarized and Catppuccin. A scheme colors both the interface and the terminals.</li>
<li><strong>As in the system</strong> follows the Windows theme; a separate scheme can be picked for the dark and the light system theme.</li>
<li><strong>Import a VS Code theme</strong> adds a color theme from a VS Code extension (a <code>.json</code> file in its <code>themes</code> folder). An imported theme is removed with the cross on its sample.</li>
</ul>`,
      },
      {
        title: 'Language',
        html: `<p>The interface language — English or Russian — is chosen in Settings; by default it follows the system language.</p>`,
      },
    ],
  },
]

export default pages
