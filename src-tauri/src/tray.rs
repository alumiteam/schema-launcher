use crate::appearance::tray_labels_for_locale;
use std::sync::Mutex;
#[cfg(windows)]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WebviewWindow, Wry};

pub const MENU_LABEL: &str = "tray-menu";

#[derive(Default)]
pub struct TrayState {
    tray: Option<TrayIcon<Wry>>,
    open_item: Option<MenuItem<Wry>>,
    exit_item: Option<MenuItem<Wry>>,
}

impl TrayState {
    pub fn available(&self) -> bool {
        self.tray.is_some()
    }
}

pub fn init_tray(app: &tauri::AppHandle, initial_locale: &str) -> TrayState {
    match build_tray(app, initial_locale) {
        Ok(state) => state,
        Err(err) => {
            eprintln!("Launcher tray unavailable: {err}");
            TrayState::default()
        }
    }
}

fn build_tray(app: &tauri::AppHandle, initial_locale: &str) -> Result<TrayState, String> {
    let (open_label, exit_label) = tray_labels_for_locale(initial_locale);
    let open_item = MenuItem::with_id(app, "tray-open", open_label, true, None::<&str>)
        .map_err(|e| format!("create tray open item: {e}"))?;
    let exit_item = MenuItem::with_id(app, "tray-exit", exit_label, true, None::<&str>)
        .map_err(|e| format!("create tray exit item: {e}"))?;
    let menu = Menu::with_items(app, &[&open_item, &exit_item])
        .map_err(|e| format!("create tray menu: {e}"))?;
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))
        .map_err(|e| format!("load tray icon: {e}"))?;

    let builder = TrayIconBuilder::with_id("schema-tray")
        .icon(icon)
        .tooltip("Schema Launcher")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-open" => crate::background::show_launcher_window(app),
            "tray-exit" => crate::background::quit_launcher_app(app),
            _ => {}
        });
    #[cfg(not(windows))]
    let builder = builder.menu(&menu);
    #[cfg(windows)]
    let skip_custom_menu = Arc::new(AtomicBool::new(false));

    let tray = builder
        .on_tray_icon_event(move |tray, event| {
            let app = tray.app_handle();
            match event {
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
                | TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                } => crate::background::show_launcher_window(app),
                #[cfg(windows)]
                TrayIconEvent::Click {
                    button: MouseButton::Right,
                    button_state: MouseButtonState::Up,
                    position,
                    ..
                } if !skip_custom_menu.swap(true, Ordering::AcqRel) => {
                    let tray = tray.clone();
                    let menu = menu.clone();
                    let skip = Arc::clone(&skip_custom_menu);
                    // WebView2 creation needs the event thread free to dispatch callbacks.
                    tauri::async_runtime::spawn_blocking(move || {
                        if let Err(error) = show_menu(tray.app_handle(), position) {
                            eprintln!("Material tray menu unavailable: {error}");
                            if tray.set_menu(Some(menu)).is_ok() {
                                return;
                            }
                        }
                        skip.store(false, Ordering::Release);
                    });
                }
                _ => {}
            }
        })
        .build(app)
        .map_err(|e| format!("register tray icon: {e}"))?;

    Ok(TrayState {
        tray: Some(tray),
        open_item: Some(open_item),
        exit_item: Some(exit_item),
    })
}

#[cfg(windows)]
fn show_menu(app: &tauri::AppHandle, cursor: tauri::PhysicalPosition<f64>) -> Result<(), String> {
    use tauri::{
        webview::PageLoadEvent, window::Color, PhysicalPosition, WebviewUrl, WebviewWindowBuilder,
    };

    if app.get_webview_window(MENU_LABEL).is_some() {
        return Ok(());
    }
    let main = app
        .get_webview_window("main")
        .ok_or("main window missing")?;
    let monitor = main
        .monitor_from_point(cursor.x, cursor.y)
        .map_err(|e| e.to_string())?
        .or_else(|| main.primary_monitor().ok().flatten())
        .ok_or("tray monitor missing")?;
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    const WIDTH: f64 = 220.0;
    const HEIGHT: f64 = 80.0;
    let max_x = area.position.x + area.size.width as i32 - (WIDTH * scale).ceil() as i32;
    let max_y = area.position.y + area.size.height as i32 - (HEIGHT * scale).ceil() as i32;
    let x = (cursor.x as i32).clamp(area.position.x, max_x.max(area.position.x));
    let y = (cursor.y as i32).clamp(area.position.y, max_y.max(area.position.y));
    let appearance = app.state::<Mutex<crate::appearance::AppearanceState>>();
    let current = appearance
        .lock()
        .map_err(|_| "appearance lock poisoned")?
        .current
        .clone();
    let (open, exit) = tray_labels_for_locale(&current.locale);
    let data = serde_json::json!({
        "theme": current.theme, "accentColor": current.accent_color,
        "locale": current.locale, "open": open, "exit": exit,
    });
    let menu = WebviewWindowBuilder::new(app, MENU_LABEL, WebviewUrl::App("tray.html".into()))
        .title("Schema Launcher")
        .position(x as f64 / scale, y as f64 / scale)
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .transparent(true)
        .shadow(false)
        .background_color(Color(0, 0, 0, 0))
        .focused(false)
        .visible(false)
        .initialization_script(format!("window.schemaTray = {data};"))
        .on_navigation(|url| url.path() == "/tray.html")
        .on_page_load(|window, event| {
            if event.event() == PageLoadEvent::Finished && event.url().path() == "/tray.html" {
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        .build()
        .map_err(|e| e.to_string())?;
    if let Err(error) = menu.set_position(PhysicalPosition::new(x, y)) {
        let _ = menu.destroy();
        return Err(error.to_string());
    }
    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MenuAction {
    Open,
    Exit,
    Dismiss,
}

#[tauri::command]
pub async fn tray_menu_action(window: WebviewWindow, action: MenuAction) -> Result<(), String> {
    if window.label() != MENU_LABEL {
        return Err("Invalid tray menu window".into());
    }
    let app = window.app_handle().clone();
    let _ = window.destroy();
    match action {
        MenuAction::Open => crate::background::show_launcher_window(&app),
        MenuAction::Exit => crate::background::quit_launcher_app(&app),
        MenuAction::Dismiss => {}
    }
    Ok(())
}

pub fn update_tray_labels(tray_state: &Mutex<TrayState>, locale: &str) {
    let Ok(guard) = tray_state.lock() else {
        return;
    };
    let (open_label, exit_label) = tray_labels_for_locale(locale);
    if let Some(item) = &guard.open_item {
        let _ = item.set_text(open_label);
    }
    if let Some(item) = &guard.exit_item {
        let _ = item.set_text(exit_label);
    }
}

pub fn teardown_tray(tray_state: &Mutex<TrayState>) {
    if let Ok(mut guard) = tray_state.lock() {
        guard.tray.take();
        guard.open_item.take();
        guard.exit_item.take();
    }
}
