use crate::appearance::{native_dialog_text, AppearanceState};
use crate::error::coded_error;
use crate::paths::{contained_path, existing_directory, installation_root, prepare_launcher_directory, safe_name};
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use tauri::Manager;

#[tauri::command(rename_all = "camelCase")]
pub async fn select_game_directory(
    app: tauri::AppHandle,
    appearance: tauri::State<'_, Mutex<AppearanceState>>,
) -> Result<String, String> {
    let locale = appearance
        .lock()
        .map(|g| g.current.locale.clone())
        .unwrap_or_else(|_| "en".to_string());
    let title = native_dialog_text(&locale, "gameDir");

    let mut dialog = rfd::AsyncFileDialog::new().set_title(title);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    Ok(match dialog.pick_folder().await {
        Some(folder) => folder.path().to_string_lossy().into_owned(),
        None => String::new(),
    })
}

#[tauri::command(rename_all = "camelCase")]
pub async fn select_java_executable(app: tauri::AppHandle) -> Result<String, String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title("Schema — Java");
    #[cfg(windows)]
    {
        dialog = dialog.add_filter("Java", &["exe"]);
    }
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let Some(file) = dialog.pick_file().await else {
        return Ok(String::new());
    };
    let path = file.path();
    let meta = fs::metadata(path)
        .map_err(|e| coded_error("launch.javaMissing", "select a regular Java executable", Some(&e)))?;
    if !meta.is_file() {
        return Err(coded_error(
            "launch.javaMissing",
            "select a regular Java executable",
            None,
        ));
    }
    Ok(path.to_string_lossy().into_owned())
}

pub fn open_directory_in_shell(directory: &Path) -> Result<(), String> {
    crate::shell_open_os(directory.as_os_str())
        .map_err(|e| coded_error("directory.openFailed", "could not open game directory", Some(&e)))
}

#[tauri::command(rename_all = "camelCase")]
pub fn open_game_directory(path: String) -> Result<(), String> {
    let dir = existing_directory(&path)?;
    open_directory_in_shell(&dir)
}

#[tauri::command(rename_all = "camelCase")]
pub fn open_launcher_directory(path: String) -> Result<(), String> {
    let dir = prepare_launcher_directory(&path)?;
    open_directory_in_shell(&dir)
}

#[tauri::command(rename_all = "camelCase")]
pub fn open_instance_directory(instance_id: String, game_directory: String) -> Result<(), String> {
    let root = installation_root(&game_directory)?;
    let target = if instance_id.is_empty() {
        root
    } else {
        if !safe_name(&instance_id) {
            return Err(coded_error("content.path", "invalid instance identifier", None));
        }
        contained_path(&root, &format!("instances/{instance_id}"))?
    };
    let prepared = prepare_launcher_directory(&target.to_string_lossy())?;
    open_directory_in_shell(&prepared)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_instance_directory_rejects_unsafe_identifiers() {
        let tmp = std::env::temp_dir().join(format!("schema-dialog-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let root_str = tmp.to_string_lossy().into_owned();
        for bad in ["../outside", "a/b", r"a\b", " trailing"] {
            assert!(open_instance_directory(bad.into(), root_str.clone()).is_err());
        }
        assert_eq!(fs::read_dir(&tmp).unwrap().count(), 0);
        let _ = fs::remove_dir_all(&tmp);
    }
}
