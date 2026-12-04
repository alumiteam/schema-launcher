use crate::error::coded_error;
use std::sync::Mutex;
use tauri::{LogicalSize, Manager, PhysicalPosition, PhysicalSize, Size};

#[derive(Default)]
pub struct WelcomeWindowState {
    pub active: bool,
    restore: bool,
    maximised: bool,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
}

#[tauri::command(rename_all = "camelCase")]
pub fn set_welcome_window(
    app: tauri::AppHandle,
    state: tauri::State<'_, Mutex<WelcomeWindowState>>,
    active: bool,
) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| coded_error("native.unavailable", "the native desktop runtime is not ready", None))?;
    let mut guard = state
        .lock()
        .map_err(|_| coded_error("welcome.lock", "welcome window lock poisoned", None))?;
    if guard.active == active {
        return Ok(());
    }

    let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
    if active {
        guard.maximised = window.is_maximized().unwrap_or(false);
        if guard.maximised {
            let _ = window.unmaximize();
        }
        let size = window
            .inner_size()
            .unwrap_or(PhysicalSize::new((1280.0 * scale) as u32, (820.0 * scale) as u32));
        let pos = window
            .outer_position()
            .unwrap_or(PhysicalPosition::new(0, 0));
        guard.width = size.width;
        guard.height = size.height;
        guard.x = pos.x;
        guard.y = pos.y;
        guard.restore = true;
        let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(640.0, 540.0))));
        let _ = window.set_size(Size::Logical(LogicalSize::new(760.0, 680.0)));
        let _ = window.center();
    } else {
        if window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        }
        let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(960.0, 680.0))));
        if guard.restore {
            let min_w = (960.0 * scale) as u32;
            let min_h = (680.0 * scale) as u32;
            let _ = window.set_size(Size::Physical(PhysicalSize::new(
                guard.width.max(min_w),
                guard.height.max(min_h),
            )));
            let _ = window.set_position(tauri::Position::Physical(PhysicalPosition::new(
                guard.x, guard.y,
            )));
            if guard.maximised {
                let _ = window.maximize();
            }
        } else {
            let _ = window.set_size(Size::Logical(LogicalSize::new(1280.0, 820.0)));
            let _ = window.center();
        }
    }
    guard.active = active;
    Ok(())
}
