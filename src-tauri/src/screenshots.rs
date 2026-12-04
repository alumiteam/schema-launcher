use crate::error::coded_error;
use crate::paths::{contained_path, installation_root, safe_name};
use base64::Engine;
use chrono::{DateTime, Utc};
use image::imageops::FilterType;
use image::{DynamicImage, ImageDecoder, ImageReader};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::SystemTime;

const MAX_SCREENSHOT_BYTES: u64 = 16 * 1024 * 1024;
const MAX_SCREENSHOT_PIXELS: u64 = 16 * 1024 * 1024;
const MAX_SCREENSHOT_ITEMS: usize = 12;
const PNG_DATA_URL: &str = "data:image/png;base64,";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotItem {
    pub id: String,
    pub name: String,
    pub taken_at: String,
    pub width: u32,
    pub height: u32,
    #[serde(rename = "thumbnailDataURL")]
    pub thumbnail_data_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotUploadResult {
    pub url: String,
    pub delete_hash: String,
}

fn valid_screenshot_name(id: &str) -> bool {
    if id.is_empty()
        || id.len() > 240
        || id.trim() != id
        || id.contains(['/', '\\', ':', '\0'])
        || !id.to_lowercase().ends_with(".png")
    {
        return false;
    }
    for c in id.chars() {
        if c < ' ' || c == '\x7f' {
            return false;
        }
    }
    Path::new(id).file_name().and_then(|f| f.to_str()) == Some(id)
}

fn screenshot_directory(instance_id: &str, game_directory: &str) -> Result<PathBuf, String> {
    let root = installation_root(game_directory)?;
    let relative = if instance_id.is_empty() {
        "screenshots".to_string()
    } else {
        if !safe_name(instance_id) {
            return Err(coded_error(
                "screenshots.path",
                "invalid instance identifier",
                None,
            ));
        }
        format!("instances/{}/screenshots", instance_id)
    };
    contained_path(&root, &relative).map_err(|e| {
        coded_error("screenshots.path", "unsafe screenshot directory", Some(&e.to_string()))
    })
}

fn create_thumbnail(img: &image::DynamicImage) -> Result<String, String> {
    let (w, h) = (img.width(), img.height());
    let (target_w, target_h) = if w > 320 || h > 180 {
        let mut new_w = w;
        let mut new_h = h;
        if new_w > 320 {
            new_h = (new_h * 320 / new_w).max(1);
            new_w = 320;
        }
        if new_h > 180 {
            new_w = (new_w * 180 / new_h).max(1);
            new_h = 180;
        }
        (new_w, new_h)
    } else {
        (w, h)
    };

    let resized = (target_w != w || target_h != h)
        .then(|| img.resize_exact(target_w, target_h, FilterType::Triangle));
    let mut bytes = Vec::new();
    let mut cursor = std::io::Cursor::new(&mut bytes);
    resized.as_ref().unwrap_or(img)
        .write_to(&mut cursor, image::ImageFormat::Png)
        .map_err(|e| coded_error("screenshots.image", "could not encode thumbnail", Some(&e.to_string())))?;

    let mut url = String::from(PNG_DATA_URL);
    base64::engine::general_purpose::STANDARD.encode_string(&bytes, &mut url);
    Ok(url)
}

#[tauri::command]
pub async fn get_screenshots(
    instance_id: String,
    game_directory: String,
) -> Result<Vec<ScreenshotItem>, String> {
    tauri::async_runtime::spawn_blocking(move || list_screenshots(&instance_id, &game_directory))
        .await
        .map_err(|e| coded_error("screenshots.image", "could not prepare thumbnails", Some(&e)))?
}

fn list_screenshots(instance_id: &str, game_directory: &str) -> Result<Vec<ScreenshotItem>, String> {
    let dir = screenshot_directory(instance_id, game_directory)?;
    if !dir.is_dir() {
        return Ok(Vec::new());
    }

    let entries = match std::fs::read_dir(&dir) {
        Ok(e) => e,
        Err(_) => return Ok(Vec::new()),
    };

    struct Candidate {
        name: String,
        modified: SystemTime,
        path: PathBuf,
    }

    let mut candidates = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !valid_screenshot_name(&name) {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.is_file() && meta.len() > 0 && meta.len() <= MAX_SCREENSHOT_BYTES {
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            candidates.push(Candidate {
                name,
                modified,
                path: entry.path(),
            });
        }
    }

    candidates.sort_by(|a, b| {
        let cmp = b.modified.cmp(&a.modified);
        if cmp == std::cmp::Ordering::Equal {
            b.name.cmp(&a.name)
        } else {
            cmp
        }
    });

    let mut items = Vec::new();
    for (idx, cand) in candidates.into_iter().enumerate() {
        if items.len() >= MAX_SCREENSHOT_ITEMS || idx >= 60 {
            break;
        }

        let Ok(reader) = ImageReader::open(&cand.path).and_then(|reader| reader.with_guessed_format()) else {
            continue;
        };
        let Ok(mut decoder) = reader.into_decoder() else {
            continue;
        };

        let (width, height) = decoder.dimensions();
        if width == 0 || height == 0 || (width as u64) * (height as u64) > MAX_SCREENSHOT_PIXELS {
            continue;
        }

        let mut limits = image::Limits::default();
        if limits.reserve(decoder.total_bytes()).and_then(|()| decoder.set_limits(limits)).is_err() {
            continue;
        }
        let Ok(img) = DynamicImage::from_decoder(decoder) else {
            continue;
        };
        let thumb_url = match create_thumbnail(&img) {
            Ok(u) => u,
            Err(_) => continue,
        };

        let taken_at = DateTime::<Utc>::from(cand.modified).to_rfc3339();

        items.push(ScreenshotItem {
            id: cand.name.clone(),
            name: cand.name,
            taken_at,
            width,
            height,
            thumbnail_data_url: thumb_url,
        });
    }

    Ok(items)
}

#[tauri::command]
pub async fn read_screenshot(
    instance_id: String,
    game_directory: String,
    id: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_screenshot_data_url(&instance_id, &game_directory, &id))
        .await
        .map_err(|e| coded_error("screenshots.read", "could not read screenshot", Some(&e)))?
}

fn read_screenshot_data_url(instance_id: &str, game_directory: &str, id: &str) -> Result<String, String> {
    if !valid_screenshot_name(id) {
        return Err(coded_error(
            "screenshots.path",
            "invalid screenshot identifier",
            None,
        ));
    }
    let dir = screenshot_directory(instance_id, game_directory)?;
    let path = contained_path(&dir, id).map_err(|e| {
        coded_error("screenshots.path", "unsafe screenshot path", Some(&e.to_string()))
    })?;

    let invalid_image = || {
        coded_error(
            "screenshots.image",
            "screenshot is missing, too large, or not a regular PNG file",
            None,
        )
    };
    let file = File::open(path).map_err(|_| invalid_image())?;
    let meta = file.metadata().map_err(|_| invalid_image())?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_SCREENSHOT_BYTES {
        return Err(invalid_image());
    }

    let read_error = |e: io::Error| coded_error("screenshots.read", "could not read screenshot", Some(&e));
    let mut url = Vec::with_capacity(PNG_DATA_URL.len() + (meta.len() as usize).div_ceil(3) * 4);
    url.extend_from_slice(PNG_DATA_URL.as_bytes());
    let mut encoder = base64::write::EncoderWriter::new(url, &base64::engine::general_purpose::STANDARD);
    let copied = io::copy(&mut file.take(MAX_SCREENSHOT_BYTES + 1), &mut encoder).map_err(read_error)?;
    if copied == 0 || copied > MAX_SCREENSHOT_BYTES {
        return Err(invalid_image());
    }
    let url = encoder.finish().map_err(read_error)?;
    String::from_utf8(url)
        .map_err(|e| coded_error("screenshots.read", "could not encode screenshot", Some(&e)))
}

#[cfg(windows)]
fn copy_screenshot_to_windows_clipboard(png_bytes: &[u8], img: &image::DynamicImage) -> Result<(), String> {
    use windows::Win32::Foundation::{GlobalFree, HANDLE};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WS_CHILD,
    };
    use windows::core::w;

    let width = img.width() as i32;
    let height = img.height() as i32;
    let dib_size = 40 + (width as usize) * (height as usize) * 4;
    let mut dib = vec![0u8; dib_size];
    dib[0..4].copy_from_slice(&40u32.to_le_bytes());
    dib[4..8].copy_from_slice(&width.to_le_bytes());
    dib[8..12].copy_from_slice(&(-height).to_le_bytes());
    dib[12..14].copy_from_slice(&1u16.to_le_bytes());
    dib[14..16].copy_from_slice(&32u16.to_le_bytes());
    dib[20..24].copy_from_slice(&((width as u32) * (height as u32) * 4).to_le_bytes());

    let rgba = img.to_rgba8();
    for y in 0..height as usize {
        for x in 0..width as usize {
            let pixel = rgba.get_pixel(x as u32, y as u32);
            let r = pixel[0] as u32;
            let g = pixel[1] as u32;
            let b = pixel[2] as u32;
            let a = pixel[3] as u32;
            let white = 255 - a;
            let idx = 40 + (y * (width as usize) + x) * 4;
            dib[idx] = (b + white).min(255) as u8;
            dib[idx + 1] = (g + white).min(255) as u8;
            dib[idx + 2] = (r + white).min(255) as u8;
            dib[idx + 3] = 255;
        }
    }

    unsafe {
        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            w!("STATIC"),
            w!(""),
            WS_CHILD,
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            None,
            None,
        )
        .map_err(|e| {
            coded_error(
                "screenshots.clipboard",
                "could not create clipboard owner",
                Some(&e.to_string()),
            )
        })?;

        if OpenClipboard(Some(hwnd)).is_err() {
            let _ = DestroyWindow(hwnd);
            return Err(coded_error(
                "screenshots.clipboard",
                "the clipboard is being used by another application",
                None,
            ));
        }

        if EmptyClipboard().is_err() {
            let _ = CloseClipboard();
            let _ = DestroyWindow(hwnd);
            return Err(coded_error(
                "screenshots.clipboard",
                "could not open image clipboard",
                None,
            ));
        }

        fn set_data(fmt: u32, data: &[u8]) -> Result<(), String> {
            unsafe {
                let hglobal = GlobalAlloc(GMEM_MOVEABLE, data.len()).map_err(|e| {
                    coded_error(
                        "screenshots.clipboard",
                        "could not allocate clipboard memory",
                        Some(&e.to_string()),
                    )
                })?;
                let ptr = GlobalLock(hglobal);
                if ptr.is_null() {
                    let _ = GlobalFree(Some(hglobal));
                    return Err(coded_error(
                        "screenshots.clipboard",
                        "could not lock clipboard memory",
                        None,
                    ));
                }
                std::ptr::copy_nonoverlapping(data.as_ptr(), ptr as *mut u8, data.len());
                let _ = GlobalUnlock(hglobal);
                if SetClipboardData(fmt, Some(HANDLE(hglobal.0))).is_err() {
                    let _ = GlobalFree(Some(hglobal));
                    return Err(coded_error(
                        "screenshots.clipboard",
                        "could not set clipboard data",
                        None,
                    ));
                }
                Ok(())
            }
        }

        // CF_DIB is 8
        let _ = set_data(8, &dib);

        let png_fmt = RegisterClipboardFormatW(w!("PNG"));
        if png_fmt != 0 {
            let _ = set_data(png_fmt, png_bytes);
        }

        let _ = CloseClipboard();
        let _ = DestroyWindow(hwnd);
    }

    Ok(())
}

#[cfg(not(windows))]
fn copy_screenshot_to_windows_clipboard(_png_bytes: &[u8], _img: &image::DynamicImage) -> Result<(), String> {
    Err(coded_error(
        "screenshots.clipboardUnavailable",
        "native image clipboard is currently available on Windows",
        None,
    ))
}

#[tauri::command]
pub async fn copy_screenshot(
    instance_id: String,
    game_directory: String,
    id: String,
) -> Result<(), String> {
    if !valid_screenshot_name(&id) {
        return Err(coded_error(
            "screenshots.path",
            "invalid screenshot identifier",
            None,
        ));
    }
    let dir = screenshot_directory(&instance_id, &game_directory)?;
    let path = contained_path(&dir, &id).map_err(|e| {
        coded_error("screenshots.path", "unsafe screenshot path", Some(&e.to_string()))
    })?;

    let data = std::fs::read(&path).map_err(|e| {
        coded_error("screenshots.read", "could not read screenshot", Some(&e.to_string()))
    })?;

    let img = image::load_from_memory(&data).map_err(|_| {
        coded_error("screenshots.image", "invalid screenshot PNG", None)
    })?;

    copy_screenshot_to_windows_clipboard(&data, &img)
}

static IMGUR_CLIENT_ID_RE: OnceLock<Regex> = OnceLock::new();

#[tauri::command]
pub async fn upload_screenshot_to_imgur(
    instance_id: String,
    game_directory: String,
    id: String,
    client_id: String,
) -> Result<ScreenshotUploadResult, String> {
    let re = IMGUR_CLIENT_ID_RE.get_or_init(|| Regex::new(r"^[A-Za-z0-9]{8,64}$").unwrap());
    if !re.is_match(&client_id) {
        return Err(coded_error(
            "screenshots.imgurClientId",
            "enter a valid Imgur client ID",
            None,
        ));
    }

    if !valid_screenshot_name(&id) {
        return Err(coded_error(
            "screenshots.path",
            "invalid screenshot identifier",
            None,
        ));
    }

    let dir = screenshot_directory(&instance_id, &game_directory)?;
    let path = contained_path(&dir, &id).map_err(|e| {
        coded_error("screenshots.path", "unsafe screenshot path", Some(&e.to_string()))
    })?;

    let data = std::fs::read(&path).map_err(|e| {
        coded_error("screenshots.read", "could not read screenshot", Some(&e.to_string()))
    })?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .unwrap_or_default();

    let part = reqwest::multipart::Part::bytes(data)
        .file_name(id)
        .mime_str("image/png")
        .map_err(|e| coded_error("screenshots.upload", "invalid mime", Some(&e.to_string())))?;

    let form = reqwest::multipart::Form::new().part("image", part);

    let resp = client
        .post("https://api.imgur.com/3/image")
        .header("Authorization", format!("Client-ID {}", client_id))
        .multipart(form)
        .send()
        .await
        .map_err(|e| coded_error("screenshots.upload", "upload failed", Some(&e.to_string())))?;

    if !resp.status().is_success() {
        return Err(coded_error(
            "screenshots.upload",
            "Imgur rejected the screenshot upload",
            None,
        ));
    }

    let val: serde_json::Value = resp.json().await.map_err(|e| {
        coded_error("screenshots.upload", "invalid response from Imgur", Some(&e.to_string()))
    })?;

    let link = val
        .get("data")
        .and_then(|d| d.get("link"))
        .and_then(|l| l.as_str())
        .ok_or_else(|| coded_error("screenshots.upload", "missing link in Imgur response", None))?
        .to_string();

    let delete_hash = val
        .get("data")
        .and_then(|d| d.get("deletehash"))
        .and_then(|dh| dh.as_str())
        .unwrap_or("")
        .to_string();

    Ok(ScreenshotUploadResult {
        url: link,
        delete_hash,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::paths::TempDirGuard;

    #[test]
    fn streams_screenshot_bytes_and_rejects_oversized_files() {
        let root = std::env::temp_dir().join(format!("schema-screenshot-test-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let _guard = TempDirGuard::new(root.clone());
        let dir = root.join("screenshots");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("test.png");
        let bytes: Vec<u8> = (0..8195).map(|index| (index % 251) as u8).collect();
        std::fs::write(&path, &bytes).unwrap();
        let directory = root.to_str().unwrap();
        let url = read_screenshot_data_url("", directory, "test.png").unwrap();
        assert_eq!(url.strip_prefix(PNG_DATA_URL).unwrap(), base64::engine::general_purpose::STANDARD.encode(bytes));

        File::create(path).unwrap().set_len(MAX_SCREENSHOT_BYTES + 1).unwrap();
        assert!(read_screenshot_data_url("", directory, "test.png").unwrap_err().starts_with("[screenshots.image]"));
    }
}
