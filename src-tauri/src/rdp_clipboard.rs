//! Shared clipboard for RDP sessions: the OS clipboard bridge of
//! ironrdp-cliprdr-native, one per session. Its messages reach the session
//! loop as `RdpCmd::Clipboard`.

use ironrdp_cliprdr::backend::{ClipboardMessage, ClipboardMessageProxy, CliprdrBackendFactory};
use tokio::sync::mpsc;

use crate::rdp::RdpCmd;

#[derive(Debug)]
struct Proxy(mpsc::UnboundedSender<RdpCmd>);

impl ClipboardMessageProxy for Proxy {
    fn send_clipboard_message(&self, message: ClipboardMessage) {
        let _ = self.0.send(RdpCmd::Clipboard(message));
    }
}

/// Keeps the OS side alive for the session; dropping it stops the bridge.
pub struct NativeClipboard {
    factory: Box<dyn CliprdrBackendFactory + Send>,
    #[cfg(target_os = "linux")]
    _linux: ironrdp_cliprdr_native::LinuxClipboard,
    #[cfg(windows)]
    windows_thread: u32,
}

impl NativeClipboard {
    pub fn channel(&self) -> ironrdp_cliprdr::CliprdrClient {
        ironrdp_cliprdr::Cliprdr::new(self.factory.build_cliprdr_backend())
    }

    /// The RDP view got focus: offer the current local clipboard to the server.
    ///
    /// WinClipboard ignores local copies while its window counts as active, as in
    /// a one-window client where that means copying inside the remote desktop. Its
    /// hidden window gets WM_ACTIVATEAPP along with all of Parsec, so a copy made in
    /// another Parsec tab (an SSH terminal) would never reach the server. Tell the
    /// window it is inactive and replay the clipboard update.
    #[cfg(windows)]
    pub fn sync(&self) {
        use windows::core::BOOL;
        use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{
            EnumThreadWindows, PostMessageW, WM_ACTIVATEAPP, WM_CLIPBOARDUPDATE,
        };

        extern "system" fn collect(window: HWND, list: LPARAM) -> BOOL {
            // SAFETY: `list` is the Vec passed below, alive for the whole enumeration
            unsafe { (*(list.0 as *mut Vec<HWND>)).push(window) };
            BOOL(1)
        }
        let mut windows: Vec<HWND> = Vec::new();
        // SAFETY: plain WinAPI calls; the clipboard thread owns only its hidden window
        unsafe {
            let _ = EnumThreadWindows(self.windows_thread, Some(collect), LPARAM(&mut windows as *mut _ as isize));
            for window in windows {
                let _ = PostMessageW(Some(window), WM_ACTIVATEAPP, WPARAM(0), LPARAM(0));
                let _ = PostMessageW(Some(window), WM_CLIPBOARDUPDATE, WPARAM(0), LPARAM(0));
            }
        }
    }

    /// The Linux bridge follows the clipboard owner by itself
    #[cfg(not(windows))]
    pub fn sync(&self) {}
}

#[cfg(target_os = "linux")]
pub fn start(session: mpsc::UnboundedSender<RdpCmd>) -> Result<NativeClipboard, String> {
    let linux = ironrdp_cliprdr_native::LinuxClipboard::new(Proxy(session)).map_err(|e| e.to_string())?;
    Ok(NativeClipboard {
        factory: linux.backend_factory(),
        _linux: linux,
    })
}

/// The clipboard window gets its own thread: Windows delivers clipboard
/// notifications and render requests only to a thread that pumps messages.
#[cfg(windows)]
pub fn start(session: mpsc::UnboundedSender<RdpCmd>) -> Result<NativeClipboard, String> {
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::WindowsAndMessaging::{DispatchMessageW, GetMessageW, TranslateMessage, MSG};

    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    std::thread::Builder::new()
        .name("rdp-clipboard".to_owned())
        .spawn(move || {
            let clipboard = match ironrdp_cliprdr_native::WinClipboard::new(Proxy(session)) {
                Ok(c) => c,
                Err(e) => {
                    let _ = ready_tx.send(Err(e.to_string()));
                    return;
                }
            };
            // SAFETY: plain WinAPI call
            let thread = unsafe { GetCurrentThreadId() };
            let _ = ready_tx.send(Ok((clipboard.backend_factory(), thread)));
            let mut msg = MSG::default();
            // SAFETY: standard message loop on the thread that owns the window;
            // GetMessageW returns 0 on WM_QUIT and -1 on error
            unsafe {
                while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }
            drop(clipboard);
        })
        .map_err(|e| e.to_string())?;
    let (factory, windows_thread) = ready_rx.recv().map_err(|_| "Clipboard thread stopped".to_owned())??;
    Ok(NativeClipboard { factory, windows_thread })
}

#[cfg(windows)]
impl Drop for NativeClipboard {
    fn drop(&mut self) {
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};
        // SAFETY: plain WinAPI call; the loop above ends on WM_QUIT
        let _ = unsafe { PostThreadMessageW(self.windows_thread, WM_QUIT, WPARAM(0), LPARAM(0)) };
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn start(_session: mpsc::UnboundedSender<RdpCmd>) -> Result<NativeClipboard, String> {
    Err("Clipboard sharing is not supported on this platform yet".to_owned())
}
