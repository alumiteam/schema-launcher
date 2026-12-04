use crate::appearance::{appearance_background, AppearanceState};
use crate::error::coded_error;
use serde::Serialize;
use std::sync::Mutex;
use tauri::{
    webview::PageLoadEvent, Emitter, Listener, Manager, Theme, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub const WIDGET_STUDIO_LABEL: &str = "widget-studio";
pub const MAX_STUDIO_WIDGET_BYTES: usize = 262_144;
pub const MAX_STUDIO_TITLE_CHARS: usize = 120;

pub fn permits_command(command: &str) -> bool {
    matches!(command, "get_platform" | "clipboard_set_text" | "add_widget_from_studio")
}

fn studio_page(url: &url::Url, launcher: &url::Url) -> bool {
    url.path() == "/widget-studio.html" && url.scheme() == launcher.scheme()
        && url.host() == launcher.host() && url.port_or_known_default() == launcher.port_or_known_default()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioWindowInitPayload {
    pub locale: String,
    pub theme: String,
    pub accent_color: String,
    pub window_control_style: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioAddWidgetPayload {
    pub title: String,
    pub content: String,
}

pub fn normalize_studio_locale(locale: Option<&str>, fallback: &str) -> String {
    let candidate = locale.unwrap_or(fallback).trim();
    match candidate {
        "en" | "ru" | "uk" | "es" | "pl" | "de" => candidate.to_string(),
        _ => match fallback {
            "en" | "ru" | "uk" | "es" | "pl" | "de" => fallback.to_string(),
            _ => "en".to_string(),
        },
    }
}

pub fn studio_window_title(locale: &str) -> &'static str {
    match locale {
        "ru" => "Schema — Окно тестирования виджетов",
        "uk" => "Schema — Вікно тестування віджетів",
        "es" => "Schema — Estudio de widgets",
        "pl" => "Schema — Okno testowe widżetów",
        "de" => "Schema — Widget-Testfenster",
        _ => "Schema — Widget Testing Studio",
    }
}

pub fn validate_studio_widget_submission(
    title: &str,
    content: &str,
) -> Result<StudioAddWidgetPayload, String> {
    if content.trim().is_empty() {
        return Err(coded_error(
            "studio.empty",
            "Schema XAML content cannot be empty",
            None,
        ));
    }
    if content.len() > MAX_STUDIO_WIDGET_BYTES {
        return Err(coded_error(
            "studio.too_large",
            "Schema XAML content exceeds the 256 KB limit",
            None,
        ));
    }
    let clean_title: String = title
        .trim()
        .chars()
        .take(MAX_STUDIO_TITLE_CHARS)
        .collect();
    if clean_title.is_empty() {
        return Err(coded_error(
            "studio.title_empty",
            "Widget title cannot be empty",
            None,
        ));
    }
    Ok(StudioAddWidgetPayload {
        title: clean_title,
        content: content.to_string(),
    })
}

#[tauri::command(rename_all = "camelCase")]
pub async fn open_widget_studio(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, Mutex<AppearanceState>>,
    locale: Option<String>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err(coded_error(
            "studio.forbidden",
            "Widget Studio can only be opened from the main launcher window",
            None,
        ));
    }

    let current = {
        let guard = state
            .lock()
            .map_err(|_| coded_error("appearance.lock", "appearance lock poisoned", None))?;
        guard.current.clone()
    };
    let effective_locale = normalize_studio_locale(locale.as_deref(), &current.locale);
    let title = studio_window_title(&effective_locale).to_string();

    if let Some(existing) = app.get_webview_window(WIDGET_STUDIO_LABEL) {
        let _ = existing.set_title(&title);
        let payload = StudioWindowInitPayload {
            locale: effective_locale,
            theme: current.theme.clone(),
            accent_color: current.accent_color.clone(),
            window_control_style: current.window_control_style.clone(),
            title,
        };
        let _ = app.emit_to(WIDGET_STUDIO_LABEL, "widget-studio:appearance", payload);
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let init_payload = StudioWindowInitPayload {
        locale: effective_locale,
        theme: current.theme.clone(),
        accent_color: current.accent_color.clone(),
        window_control_style: current.window_control_style.clone(),
        title: title.clone(),
    };
    let init_json =
        serde_json::to_string(&init_payload).map_err(|e| format!("studio init error: {e}"))?;

    let launcher_url = window.url().map_err(|_| "Studio origin unavailable".to_string())?;
    let studio = WebviewWindowBuilder::new(
        &app,
        WIDGET_STUDIO_LABEL,
        WebviewUrl::App("widget-studio.html".into()),
    )
    .title(&title)
    .inner_size(1080.0, 740.0)
    .min_inner_size(860.0, 580.0)
    .center()
    .decorations(false)
    .visible(false)
    .background_color(appearance_background(&current.theme))
    .initialization_script(format!("window.__SCHEMA_STUDIO_INIT__ = {init_json};"))
    .on_navigation(move |url| studio_page(url, &launcher_url))
    .on_page_load(move |win, event| {
        if event.event() == PageLoadEvent::Finished
            && event.url().path() == "/widget-studio.html"
        {
            let _ = win.show();
            let _ = win.set_focus();
        }
    })
    .build()
    .map_err(|e| format!("failed to open widget studio window: {e}"))?;

    crate::configure_native_webview(&studio);

    let _ = studio.set_theme(Some(if current.theme == "dark" {
        Theme::Dark
    } else {
        Theme::Light
    }));

    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn add_widget_from_studio(
    app: tauri::AppHandle,
    window: WebviewWindow,
    title: String,
    content: String,
) -> Result<(), String> {
    if window.label() != WIDGET_STUDIO_LABEL && window.label() != "main" {
        return Err(coded_error(
            "studio.forbidden",
            "Only Widget Studio can submit widgets through this command",
            None,
        ));
    }
    let payload = validate_studio_widget_submission(&title, &content)?;
    if app.get_webview_window("main").is_none() {
        return Err(coded_error(
            "studio.main_missing",
            "Main launcher window is not available",
            None,
        ));
    }
    let mut id = [0u8; 16];
    getrandom::fill(&mut id).map_err(|e| format!("could not create widget request: {e}"))?;
    let reply = format!("widget-studio:result:{}", hex::encode(id));
    let (send, receive) = tokio::sync::oneshot::channel();
    let listener = app.once(&reply, move |event| {
        let result = serde_json::from_str::<Option<String>>(event.payload())
            .map_err(|e| format!("invalid widget save reply: {e}"))
            .and_then(|error| error.map_or(Ok(()), Err));
        let _ = send.send(result);
    });
    let result = async {
        app.emit_to("main", "widget-studio:add", serde_json::json!({
            "title": payload.title,
            "content": payload.content,
            "reply": reply,
        })).map_err(|e| format!("failed to deliver widget to main launcher: {e}"))?;
        tokio::time::timeout(std::time::Duration::from_secs(30), receive)
            .await.map_err(|_| "Widget save confirmation timed out".to_string())?
            .map_err(|_| "Widget save confirmation was lost".to_string())?
    }.await;
    app.unlisten(listener);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_local_studio_page_and_editor_commands_are_allowed() {
        let page = url::Url::parse("http://tauri.localhost/widget-studio.html").unwrap();
        assert!(studio_page(&page, &page));
        assert!(!studio_page(&url::Url::parse("https://example.org/widget-studio.html").unwrap(), &page));
        assert!(permits_command("add_widget_from_studio"));
        assert!(!permits_command("save_config"));
        assert!(!permits_command("local_ai_chat"));
    }

    #[test]
    fn validates_title_and_size_bounds() {
        assert!(validate_studio_widget_submission("Server", "   ").is_err());
        assert!(validate_studio_widget_submission("   ", "<Widget title=\"X\" />").is_err());

        let too_big = "a".repeat(MAX_STUDIO_WIDGET_BYTES + 1);
        assert!(validate_studio_widget_submission("Big", &too_big).is_err());

        let long_title = "T".repeat(MAX_STUDIO_TITLE_CHARS + 20);
        let ok = validate_studio_widget_submission(&long_title, "<Widget title=\"Ok\" />")
            .expect("valid widget");
        assert_eq!(ok.title.chars().count(), MAX_STUDIO_TITLE_CHARS);
    }

    #[test]
    fn resolves_studio_titles_and_locales() {
        assert_eq!(normalize_studio_locale(Some("uk"), "en"), "uk");
        assert_eq!(normalize_studio_locale(Some("fr"), "ru"), "ru");
        assert_eq!(normalize_studio_locale(None, "unknown"), "en");
        assert!(studio_window_title("uk").contains("тестування"));
    }
}
