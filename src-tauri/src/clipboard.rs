use crate::error::coded_error;

#[cfg(windows)]
pub fn set_clipboard_text(text: &str) -> Result<(), String> {
    use std::ptr::copy_nonoverlapping;
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    const CF_UNICODETEXT: u32 = 13;
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let byte_len = wide.len() * std::mem::size_of::<u16>();

    unsafe {
        if OpenClipboard(None).is_err() {
            return Err(coded_error(
                "clipboard.busy",
                "could not open system clipboard",
                None,
            ));
        }
        struct ClipboardGuard;
        impl Drop for ClipboardGuard {
            fn drop(&mut self) {
                unsafe {
                    let _ = CloseClipboard();
                }
            }
        }
        let _clip = ClipboardGuard;
        if EmptyClipboard().is_err() {
            return Err(coded_error(
                "clipboard.empty",
                "could not clear system clipboard",
                None,
            ));
        }
        let hmem: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE, byte_len).map_err(|e| {
            coded_error("clipboard.alloc", "could not allocate clipboard buffer", Some(&e))
        })?;
        let ptr = GlobalLock(hmem);
        if ptr.is_null() {
            let _ = GlobalFree(Some(hmem));
            return Err(coded_error(
                "clipboard.lock",
                "could not lock clipboard buffer",
                None,
            ));
        }
        copy_nonoverlapping(wide.as_ptr(), ptr as *mut u16, wide.len());
        let _ = GlobalUnlock(hmem);
        if SetClipboardData(CF_UNICODETEXT, Some(HANDLE(hmem.0))).is_err() {
            let _ = GlobalFree(Some(hmem));
            return Err(coded_error(
                "clipboard.set",
                "could not write text to clipboard",
                None,
            ));
        }
    }
    Ok(())
}

#[cfg(any(not(windows), test))]
fn clipboard_helpers(macos: bool, wayland: bool) -> &'static [(&'static str, &'static [&'static str])] {
    if macos {
        &[("pbcopy", &[])]
    } else if wayland {
        &[
            ("wl-copy", &[]),
            ("xclip", &["-selection", "clipboard"]),
            ("xsel", &["--clipboard", "--input"]),
        ]
    } else {
        &[
            ("xclip", &["-selection", "clipboard"]),
            ("xsel", &["--clipboard", "--input"]),
            ("wl-copy", &[]),
        ]
    }
}

#[cfg(not(windows))]
pub fn set_clipboard_text(text: &str) -> Result<(), String> {
    use std::io::Write;
    use std::process::{Command, Stdio};

    let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty());
    let helpers = clipboard_helpers(cfg!(target_os = "macos"), wayland);
    let mut last_error = None;

    for &(program, args) in helpers {
        let mut child = match Command::new(program).args(args).stdin(Stdio::piped()).spawn() {
            Ok(child) => child,
            Err(err) => {
                last_error = Some(err.to_string());
                continue;
            }
        };
        if let Some(mut stdin) = child.stdin.take() {
            if let Err(err) = stdin.write_all(text.as_bytes()) {
                last_error = Some(err.to_string());
                let _ = child.wait();
                continue;
            }
        }
        match child.wait() {
            Ok(status) if status.success() => return Ok(()),
            Ok(status) => last_error = Some(format!("{program} exited with {status}")),
            Err(err) => last_error = Some(err.to_string()),
        }
    }

    Err(coded_error(
        "clipboard.set",
        "clipboard helper unavailable",
        last_error.as_ref().map(|e| e as &dyn std::fmt::Display),
    ))
}

#[cfg(test)]
mod tests {
    use super::clipboard_helpers;

    #[test]
    fn picks_platform_clipboard_helpers_in_priority_order() {
        assert_eq!(clipboard_helpers(true, false)[0].0, "pbcopy");
        assert_eq!(clipboard_helpers(false, true)[0].0, "wl-copy");
        assert_eq!(clipboard_helpers(false, false)[0].0, "xclip");
    }
}

#[tauri::command]
pub fn clipboard_set_text(text: String) -> Result<(), String> {
    set_clipboard_text(&text)
}
