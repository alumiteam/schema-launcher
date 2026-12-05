use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
#[cfg(windows)]
use tokio::net::windows::named_pipe::NamedPipeClient as DiscordStream;
#[cfg(unix)]
use tokio::net::UnixStream as DiscordStream;
use tokio::sync::Mutex;
use url::Url;

const DISCORD_HANDSHAKE: u32 = 0;
const DISCORD_FRAME: u32 = 1;
const DISCORD_PING: u32 = 3;
const DISCORD_PONG: u32 = 4;
const MAX_DISCORD_FRAME: usize = 64 * 1024;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordPresenceButton {
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordPresenceRequest {
    pub enabled: bool,
    pub application_id: String,
    #[serde(default)]
    pub details: String,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub large_image: String,
    #[serde(default)]
    pub large_text: String,
    #[serde(default)]
    pub small_image: String,
    #[serde(default)]
    pub small_text: String,
    #[serde(default)]
    pub started_at: i64,
    #[serde(default)]
    pub buttons: Vec<DiscordPresenceButton>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordPresenceStatus {
    pub connected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
}

pub struct DiscordClient {
    pipe: DiscordStream,
    sequence: AtomicU64,
    app_id: String,
}

#[derive(Default)]
pub struct DiscordState {
    client: Arc<Mutex<Option<DiscordClient>>>,
}

fn now_epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn validate_discord_text(text: &str, name: &str) -> Result<String, String> {
    let trimmed = text.trim();
    if trimmed.chars().count() > 128 {
        return Err("[discord.text] Discord status text is limited to 128 characters".to_string());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("[discord.text] Discord status text contains a control character".to_string());
    }
    let _ = name;
    Ok(trimmed.to_string())
}

fn validate_discord_image(image: &str) -> Result<String, String> {
    let trimmed = image.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let is_asset_key = trimmed.len() <= 256
        && trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.' || b == b'-');
    if is_asset_key {
        return Ok(trimmed.to_string());
    }
    if let Ok(parsed) = Url::parse(trimmed) {
        if parsed.scheme() == "https"
            && parsed.host_str().is_some()
            && parsed.username().is_empty()
            && parsed.password().is_none()
            && trimmed.len() <= 256
        {
            return Ok(trimmed.to_string());
        }
    }
    Err("[discord.image] Discord images must be an uploaded asset key or an HTTPS image URL".to_string())
}

fn validate_discord_presence(mut req: DiscordPresenceRequest) -> Result<DiscordPresenceRequest, String> {
    req.application_id = req.application_id.trim().to_string();
    if req.application_id.len() < 16
        || req.application_id.len() > 20
        || !req.application_id.bytes().all(|b| b.is_ascii_digit())
        || req.application_id.parse::<u64>().unwrap_or(0) == 0
    {
        return Err("[discord.applicationId] enter your Discord application ID".to_string());
    }

    req.details = validate_discord_text(&req.details, "details")?;
    req.state = validate_discord_text(&req.state, "state")?;
    req.large_text = validate_discord_text(&req.large_text, "largeText")?;
    req.small_text = validate_discord_text(&req.small_text, "smallText")?;
    req.large_image = validate_discord_image(&req.large_image)?;
    req.small_image = validate_discord_image(&req.small_image)?;

    if req.buttons.len() > 2 {
        return Err("[discord.buttons] Discord supports up to two buttons".to_string());
    }
    for b in &mut req.buttons {
        b.label = b.label.trim().to_string();
        b.url = b.url.trim().to_string();
        let count = b.label.chars().count();
        if count < 1 || count > 32 || b.label.chars().any(|c| c.is_control()) {
            return Err("[discord.buttons] Discord buttons need a label of 1–32 characters and an HTTPS URL".to_string());
        }
        if let Ok(parsed) = Url::parse(&b.url) {
            if parsed.scheme() != "https"
                || parsed.host_str().is_none()
                || !parsed.username().is_empty()
                || parsed.password().is_some()
                || b.url.len() > 512
            {
                return Err("[discord.buttons] Discord buttons need a label of 1–32 characters and an HTTPS URL".to_string());
            }
        } else {
            return Err("[discord.buttons] Discord buttons need a label of 1–32 characters and an HTTPS URL".to_string());
        }
    }

    let now = now_epoch_secs();
    if req.started_at == 0 {
        req.started_at = now;
    }
    if req.started_at < 0 || req.started_at > now + 86400 {
        return Err("[discord.timestamp] invalid Discord session start time".to_string());
    }

    Ok(req)
}

async fn write_discord_frame(pipe: &mut DiscordStream, opcode: u32, payload: &[u8]) -> Result<(), std::io::Error> {
    if payload.len() > MAX_DISCORD_FRAME {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "frame exceeds limit"));
    }
    let mut header = [0u8; 8];
    header[0..4].copy_from_slice(&opcode.to_le_bytes());
    header[4..8].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    pipe.write_all(&header).await?;
    pipe.write_all(payload).await?;
    pipe.flush().await?;
    Ok(())
}

async fn read_discord_frame(pipe: &mut DiscordStream) -> Result<(u32, Vec<u8>), std::io::Error> {
    let mut header = [0u8; 8];
    pipe.read_exact(&mut header).await?;
    let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let length = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if length > MAX_DISCORD_FRAME || opcode > DISCORD_PONG {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "invalid Discord frame"));
    }
    let mut payload = vec![0u8; length];
    pipe.read_exact(&mut payload).await?;
    Ok((opcode, payload))
}

#[cfg(unix)]
async fn open_discord_pipe() -> Result<DiscordStream, std::io::Error> {
    let runtime = std::env::var_os("XDG_RUNTIME_DIR").map(std::path::PathBuf::from);
    for dir in runtime.into_iter().chain([std::env::temp_dir()]) {
        for i in 0..10 {
            if let Ok(stream) = DiscordStream::connect(dir.join(format!("discord-ipc-{i}"))).await {
                return Ok(stream);
            }
        }
    }
    Err(std::io::Error::new(std::io::ErrorKind::NotFound, "no Discord socket found"))
}

#[cfg(windows)]
async fn open_discord_pipe() -> Result<DiscordStream, std::io::Error> {
    for i in 0..10 {
        let pipe_name = format!(r"\\.\pipe\discord-ipc-{}", i);
        if let Ok(client) = tokio::net::windows::named_pipe::ClientOptions::new().open(&pipe_name) {
            return Ok(client);
        }
    }
    Err(std::io::Error::new(std::io::ErrorKind::NotFound, "no discord pipe found"))
}

async fn connect_discord(app_id: &str) -> Result<DiscordClient, std::io::Error> {
    let mut pipe = open_discord_pipe().await?;
    let handshake = serde_json::json!({
        "v": 1,
        "client_id": app_id,
    });
    let payload = serde_json::to_vec(&handshake)?;
    write_discord_frame(&mut pipe, DISCORD_HANDSHAKE, &payload).await?;

    let timeout_duration = Duration::from_secs(3);
    let start = tokio::time::Instant::now();

    loop {
        if start.elapsed() > timeout_duration {
            return Err(std::io::Error::new(std::io::ErrorKind::TimedOut, "handshake timed out"));
        }
        let read_future = read_discord_frame(&mut pipe);
        let (opcode, msg) = tokio::time::timeout(Duration::from_millis(1500), read_future)
            .await
            .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "read timed out"))??;

        if opcode == DISCORD_PING {
            let _ = write_discord_frame(&mut pipe, DISCORD_PONG, &msg).await;
            continue;
        }

        if opcode == DISCORD_FRAME {
            if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&msg) {
                if v.get("evt").and_then(|e| e.as_str()) == Some("READY") {
                    return Ok(DiscordClient {
                        pipe,
                        sequence: AtomicU64::new(1),
                        app_id: app_id.to_string(),
                    });
                }
            }
        }
    }
}

impl DiscordClient {
    async fn set_activity(&mut self, activity: Option<serde_json::Value>) -> Result<(), std::io::Error> {
        let seq = self.sequence.fetch_add(1, Ordering::SeqCst);
        let nonce = format!("{}-{}", now_epoch_secs(), seq);
        let pid = std::process::id();

        let req = serde_json::json!({
            "cmd": "SET_ACTIVITY",
            "nonce": nonce,
            "args": {
                "pid": pid,
                "activity": activity,
            }
        });
        let payload = serde_json::to_vec(&req)?;
        write_discord_frame(&mut self.pipe, DISCORD_FRAME, &payload).await?;

        // Read response with timeout
        let read_future = read_discord_frame(&mut self.pipe);
        if let Ok(Ok((DISCORD_FRAME, resp))) = tokio::time::timeout(Duration::from_secs(3), read_future).await {
            if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&resp) {
                if v.get("evt").and_then(|e| e.as_str()) == Some("ERROR") {
                    return Err(std::io::Error::new(std::io::ErrorKind::Other, "discord rejected activity"));
                }
            }
        }
        Ok(())
    }
}

fn build_discord_activity(req: &DiscordPresenceRequest) -> serde_json::Value {
    let mut activity = serde_json::json!({
        "type": 0,
        "timestamps": {
            "start": req.started_at,
        }
    });

    if !req.details.is_empty() {
        activity["details"] = serde_json::Value::String(req.details.clone());
    }
    if !req.state.is_empty() {
        activity["state"] = serde_json::Value::String(req.state.clone());
    }

    let mut assets = serde_json::Map::new();
    if !req.large_image.is_empty() {
        assets.insert("large_image".to_string(), serde_json::Value::String(req.large_image.clone()));
        if !req.large_text.is_empty() {
            assets.insert("large_text".to_string(), serde_json::Value::String(req.large_text.clone()));
        }
    }
    if !req.small_image.is_empty() {
        assets.insert("small_image".to_string(), serde_json::Value::String(req.small_image.clone()));
        if !req.small_text.is_empty() {
            assets.insert("small_text".to_string(), serde_json::Value::String(req.small_text.clone()));
        }
    }
    if !assets.is_empty() {
        activity["assets"] = serde_json::Value::Object(assets);
    }

    if !req.buttons.is_empty() {
        let buttons_json: Vec<serde_json::Value> = req
            .buttons
            .iter()
            .map(|b| {
                serde_json::json!({
                    "label": b.label,
                    "url": b.url,
                })
            })
            .collect();
        activity["buttons"] = serde_json::Value::Array(buttons_json);
    }

    activity
}

#[tauri::command]
pub async fn set_discord_presence(
    state: tauri::State<'_, DiscordState>,
    request: DiscordPresenceRequest,
) -> Result<DiscordPresenceStatus, String> {
    if !request.enabled {
        let _ = clear_discord_presence(state).await;
        return Ok(DiscordPresenceStatus {
            connected: false,
            error_code: None,
        });
    }

    let valid_req = validate_discord_presence(request)?;
    let mut guard = state.client.lock().await;

    // Disconnect if app ID changed
    if let Some(existing) = guard.as_ref() {
        if existing.app_id != valid_req.application_id {
            *guard = None;
        }
    }

    if guard.is_none() {
        match connect_discord(&valid_req.application_id).await {
            Ok(client) => {
                *guard = Some(client);
            }
            Err(_) => {
                return Ok(DiscordPresenceStatus {
                    connected: false,
                    error_code: Some("discord.unavailable".to_string()),
                });
            }
        }
    }

    let activity = build_discord_activity(&valid_req);
    if let Some(client) = guard.as_mut() {
        if let Err(_) = client.set_activity(Some(activity)).await {
            *guard = None;
            return Ok(DiscordPresenceStatus {
                connected: false,
                error_code: Some("discord.rejected".to_string()),
            });
        }
    }

    Ok(DiscordPresenceStatus {
        connected: true,
        error_code: None,
    })
}

#[tauri::command]
pub async fn clear_discord_presence(
    state: tauri::State<'_, DiscordState>,
) -> Result<(), String> {
    let mut guard = state.client.lock().await;
    if let Some(mut client) = guard.take() {
        let _ = client.set_activity(None).await;
    }
    Ok(())
}
