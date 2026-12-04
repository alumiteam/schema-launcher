fn main() {
    #[allow(unused_mut)]
    let mut windows = tauri_build::WindowsAttributes::new();

    #[cfg(windows)]
    {
        // windres (GNU binutils) fails on non-ASCII characters in CARGO_MANIFEST_DIR (e.g. "Документи").
        // Copy the icon into OUT_DIR (which lives under CARGO_TARGET_DIR) when possible.
        let icon_src = std::path::Path::new("icons/icon.ico");
        if icon_src.exists() {
            println!("cargo:rerun-if-changed=icons/icon.ico");
            if let Ok(out_dir) = std::env::var("OUT_DIR") {
                let out_icon = std::path::PathBuf::from(out_dir).join("schema-launcher-icon.ico");
                if std::fs::copy(icon_src, &out_icon).is_ok() {
                    windows = windows.window_icon_path(out_icon);
                }
            }
        }
    }

    let attributes = tauri_build::Attributes::new().windows_attributes(windows);
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
