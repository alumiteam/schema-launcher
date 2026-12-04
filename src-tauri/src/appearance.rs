use crate::config::{load_config_document_locked, ConfigState};
use crate::error::coded_error;
use serde::Deserialize;
use serde_json::Value;
use std::sync::Mutex;
use tauri::{window::Color, Emitter, Manager, Theme};

#[derive(Debug, Clone)]
pub struct AppearanceRequest {
    pub locale: String,
    pub theme: String,
    pub accent_color: String,
    pub window_control_style: String,
}

impl Default for AppearanceRequest {
    fn default() -> Self {
        Self {
            locale: "en".to_string(),
            theme: "light".to_string(),
            accent_color: "#6750a4".to_string(),
            window_control_style: "material".to_string(),
        }
    }
}

#[derive(Default)]
pub struct AppearanceState {
    pub current: AppearanceRequest,
    pub applied: bool,
}

pub fn normalize_appearance(mut request: AppearanceRequest) -> AppearanceRequest {
    match request.locale.as_str() {
        "en" | "ru" | "uk" | "es" | "pl" | "de" => {}
        _ => request.locale = "en".to_string(),
    }
    if request.theme != "dark" {
        request.theme = "light".to_string();
    }
    if !matches!(request.window_control_style.as_str(), "macos" | "windows" | "material") {
        request.window_control_style = "material".to_string();
    }
    request
}

pub fn window_title(locale: &str) -> &'static str {
    match locale {
        "ru" | "uk" => "Schema — Лаунчер Minecraft",
        "es" => "Schema — Lanzador de Minecraft",
        "pl" => "Schema — Launcher Minecraft",
        "de" => "Schema — Minecraft-Launcher",
        _ => "Schema — Minecraft Launcher",
    }
}

pub fn tray_labels_for_locale(locale: &str) -> (&'static str, &'static str) {
    match locale {
        "ru" => ("Открыть Schema Launcher", "Выйти"),
        "uk" => ("Відкрити Schema Launcher", "Вийти"),
        "es" => ("Abrir Schema Launcher", "Salir"),
        "pl" => ("Otwórz Schema Launcher", "Wyjdź"),
        "de" => ("Schema Launcher öffnen", "Beenden"),
        _ => ("Open Schema Launcher", "Exit"),
    }
}

pub fn native_dialog_text(locale: &str, key: &str) -> &'static str {
    match (key, locale) {
        ("gameDir", "ru") => "Выберите папку Minecraft",
        ("gameDir", "uk") => "Виберіть папку Minecraft",
        ("gameDir", "es") => "Selecciona la carpeta de Minecraft",
        ("gameDir", "pl") => "Wybierz folder Minecraft",
        ("gameDir", "de") => "Minecraft-Spielordner auswählen",
        ("gameDir", _) => "Select Minecraft game directory",
        ("consoleSave", "ru") => "Сохранить журнал Minecraft",
        ("consoleSave", "uk") => "Зберегти журнал Minecraft",
        ("consoleSave", "es") => "Guardar registro de Minecraft",
        ("consoleSave", "pl") => "Zapisz dziennik Minecrafta",
        ("consoleSave", "de") => "Minecraft-Protokoll speichern",
        ("consoleSave", _) => "Save Minecraft console",
        ("consoleLog", "ru") => "Журнал Minecraft",
        ("consoleLog", "uk") => "Журнал Minecraft",
        ("consoleLog", "es") => "Registro de Minecraft",
        ("consoleLog", "pl") => "Dziennik Minecrafta",
        ("consoleLog", "de") => "Minecraft-Protokoll",
        ("consoleLog", _) => "Minecraft log",
        _ => "",
    }
}

pub fn appearance_background(theme: &str) -> Color {
    if theme == "dark" {
        Color(20, 22, 27, 255)
    } else {
        Color(243, 245, 248, 255)
    }
}

pub fn initial_appearance_from_config(cfg_state: &mut ConfigState) -> (AppearanceRequest, bool) {
    let mut appearance = AppearanceRequest::default();
    let mut start_welcome = true;
    if let Ok((loaded, document)) = load_config_document_locked(cfg_state) {
        start_welcome = !loaded.exists;
        if let Some(settings) = document.as_ref().and_then(|doc| doc.get("settings")) {
            start_welcome |= settings["developerMode"].as_bool() == Some(true)
                && settings.pointer("/developer/showWelcomeOnLaunch").and_then(Value::as_bool)
                    == Some(true);
            if let Some(loc) = settings.get("locale").and_then(Value::as_str) {
                appearance.locale = loc.to_string();
            }
            if let Some(theme) = settings.get("theme").and_then(Value::as_str) {
                appearance.theme = theme.to_string();
            }
            if let Some(accent) = settings.get("accentColor").and_then(Value::as_str) {
                appearance.accent_color = accent.to_string();
            }
            if let Some(style) = settings
                .pointer("/interfaceAppearance/windowControlStyle")
                .and_then(Value::as_str)
            {
                appearance.window_control_style = style.to_string();
            }
        }
        if loaded.error_code.is_none() {
            cfg_state.cache_startup_config(loaded);
        }
    }
    (normalize_appearance(appearance), start_welcome)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyAppearancePayload {
    pub theme: String,
    pub locale: String,
    pub accent_color: Option<String>,
    pub window_control_style: Option<String>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn apply_appearance(
    app: tauri::AppHandle,
    state: tauri::State<'_, Mutex<AppearanceState>>,
    tray_state: tauri::State<'_, Mutex<crate::tray::TrayState>>,
    settings: ApplyAppearancePayload,
) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| coded_error("native.unavailable", "the native desktop runtime is not ready", None))?;

    let mut guard = state
        .lock()
        .map_err(|_| coded_error("appearance.lock", "appearance lock poisoned", None))?;
    let prev = guard.current.clone();
    let mut next = prev.clone();
    next.theme = settings.theme;
    next.locale = settings.locale;
    if let Some(accent) = settings.accent_color {
        next.accent_color = accent;
    }
    if let Some(style) = settings.window_control_style {
        next.window_control_style = style;
    }
    let next = normalize_appearance(next);
    let applied = guard.applied;
    let title_changed = !applied || window_title(&prev.locale) != window_title(&next.locale);
    let locale_changed = !applied || prev.locale != next.locale;
    let theme_changed = !applied || prev.theme != next.theme;
    let accent_changed = !applied || prev.accent_color != next.accent_color;
    let control_style_changed = !applied || prev.window_control_style != next.window_control_style;

    guard.current = next.clone();
    if title_changed {
        let _ = window.set_title(window_title(&next.locale));
    }
    if theme_changed {
        let _ = window.set_theme(Some(if next.theme == "dark" { Theme::Dark } else { Theme::Light }));
        let _ = window.set_background_color(Some(appearance_background(&next.theme)));
    }
    guard.applied = true;
    drop(guard);

    if locale_changed {
        crate::tray::update_tray_labels(&tray_state, &next.locale);
    }

    if let Some(studio) = app.get_webview_window(crate::widget_studio::WIDGET_STUDIO_LABEL) {
        let studio_title = crate::widget_studio::studio_window_title(&next.locale);
        if locale_changed {
            let _ = studio.set_title(studio_title);
        }
        if theme_changed {
            let _ = studio.set_theme(Some(if next.theme == "dark" { Theme::Dark } else { Theme::Light }));
            let _ = studio.set_background_color(Some(appearance_background(&next.theme)));
        }
        if locale_changed || theme_changed || accent_changed || control_style_changed {
            let _ = app.emit_to(
                crate::widget_studio::WIDGET_STUDIO_LABEL,
                "widget-studio:appearance",
                crate::widget_studio::StudioWindowInitPayload {
                    locale: next.locale.clone(),
                    theme: next.theme.clone(),
                    accent_color: next.accent_color.clone(),
                    window_control_style: next.window_control_style.clone(),
                    title: studio_title.to_string(),
                },
            );
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_unknown_locale_theme_and_window_control_style() {
        let n = normalize_appearance(AppearanceRequest {
            locale: "fr".into(),
            theme: "sepia".into(),
            window_control_style: "invalid".into(),
            ..Default::default()
        });
        assert_eq!(n.locale, "en");
        assert_eq!(n.theme, "light");
        assert_eq!(n.window_control_style, "material");
    }
}
