use crate::auth::AuthRuntime;
use crate::console::ConsoleManager;
use crate::downloads::InstallJobs;
use crate::tray::{teardown_tray, TrayState};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};

#[derive(Default)]
pub struct BackgroundState {
    pub in_background: bool,
    pub exit_requested: bool,
}

#[cfg(windows)]
pub fn trim_launcher_memory() {
    use windows::Win32::System::Threading::{GetCurrentProcess, SetProcessWorkingSetSize};
    unsafe {
        let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
    }
}

#[cfg(not(windows))]
pub fn trim_launcher_memory() {}

#[cfg(windows)]
fn set_launcher_webview_background(window: &tauri::WebviewWindow, hidden: bool) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::ICoreWebView2_3, TrySuspendCompletedHandler};
    use windows::core::Interface;
    let _ = window.with_webview(move |webview| unsafe {
        let controller = webview.controller();
        if let Ok(view) = controller.CoreWebView2().and_then(|view| view.cast::<ICoreWebView2_3>()) {
            if hidden {
                if controller.SetIsVisible(false).is_ok() {
                    let _ = view.TrySuspend(&TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(()))));
                }
            } else {
                let _ = view.Resume();
                let _ = controller.SetIsVisible(true);
            }
        }
    });
}

#[cfg(not(windows))]
fn set_launcher_webview_background(_window: &tauri::WebviewWindow, _hidden: bool) {}

pub fn show_launcher_window(app: &tauri::AppHandle) {
    if let Some(bg) = app.try_state::<Mutex<BackgroundState>>() {
        if let Ok(mut guard) = bg.lock() {
            guard.in_background = false;
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        set_launcher_webview_background(&window, false);
        let _ = window.set_focus();
    }
    let _ = app.emit("launcher:background", false);
}

pub fn hide_to_background_if_available(app: &tauri::AppHandle, force_hide: bool) -> bool {
    let tray_available = app
        .try_state::<Mutex<TrayState>>()
        .and_then(|s| s.lock().ok().map(|g| g.available()))
        .unwrap_or(false);

    let should_hide = if let Some(bg) = app.try_state::<Mutex<BackgroundState>>() {
        if let Ok(mut guard) = bg.lock() {
            if !guard.exit_requested && (tray_available || force_hide) {
                guard.in_background = true;
                true
            } else {
                false
            }
        } else {
            false
        }
    } else {
        false
    };

    if should_hide {
        if let Some(window) = app.get_webview_window("main") {
            crate::youtube::close_for_window(&window);
            let _ = window.hide();
        }
        let _ = app.emit("launcher:background", true);
        // Pending installs and Widget Studio saves can need the launcher's JavaScript.
        let installing = app.try_state::<Arc<InstallJobs>>().is_some_and(|jobs| jobs.has_active_jobs());
        if !installing && app.get_webview_window(crate::widget_studio::WIDGET_STUDIO_LABEL).is_none() {
            if let Some(window) = app.get_webview_window("main") {
                set_launcher_webview_background(&window, true);
            }
        }
        trim_launcher_memory();
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(450));
            trim_launcher_memory();
        });
    }
    should_hide
}

pub fn shutdown_background_services(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        crate::youtube::close_for_window(&window);
    }
    if let Some(auth) = app.try_state::<Arc<AuthRuntime>>() {
        auth.cancel_all_logins();
    }
    if let Some(jobs) = app.try_state::<Arc<InstallJobs>>() {
        jobs.cancel_all();
    }
    if let Some(tray) = app.try_state::<Mutex<TrayState>>() {
        teardown_tray(&tray);
    }
}

pub fn quit_launcher_app(app: &tauri::AppHandle) {
    if let Some(bg) = app.try_state::<Mutex<BackgroundState>>() {
        if let Ok(mut guard) = bg.lock() {
            guard.exit_requested = true;
        }
    }
    shutdown_background_services(app);
    app.exit(0);
}

#[tauri::command(rename_all = "camelCase")]
pub fn show_launcher(app: tauri::AppHandle) {
    show_launcher_window(&app);
}

#[tauri::command(rename_all = "camelCase")]
pub fn quit_launcher(app: tauri::AppHandle) {
    quit_launcher_app(&app);
}

#[tauri::command(rename_all = "camelCase")]
pub fn close_launcher_after_launch(
    app: tauri::AppHandle,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    session_id: String,
) -> Result<(), String> {
    console.can_close_after_launch(&session_id)?;
    hide_to_background_if_available(&app, true);
    Ok(())
}
