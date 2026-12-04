use crate::launch::parse_minecraft_server_address;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Cursor, Read};
use std::net::{IpAddr, SocketAddr};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::Semaphore;

const MINECRAFT_PACKET_LIMIT: usize = 1024 * 1024;
const MINECRAFT_LIVE_PROTOCOL: i32 = 767;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftServerStatus {
    pub address: String,
    pub online: bool,
    #[serde(rename = "latencyMS")]
    pub latency_ms: i64,
    pub players_online: i32,
    pub players_max: i32,
    pub version: String,
    pub description: String,
    #[serde(rename = "iconDataURL")]
    pub icon_data_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn write_varint(buf: &mut Vec<u8>, value: i32) {
    let mut remaining = value as u32;
    loop {
        let mut part = (remaining & 0x7F) as u8;
        remaining >>= 7;
        if remaining != 0 {
            part |= 0x80;
        }
        buf.push(part);
        if remaining == 0 {
            break;
        }
    }
}

fn read_varint<R: Read>(reader: &mut R) -> Result<i32, std::io::Error> {
    let mut value: u32 = 0;
    for i in 0..5 {
        let mut part = [0u8; 1];
        reader.read_exact(&mut part)?;
        let byte = part[0];
        if i == 4 && byte > 15 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "oversized VarInt",
            ));
        }
        value |= ((byte & 0x7F) as u32) << (7 * i);
        if (byte & 0x80) == 0 {
            return Ok(value as i32);
        }
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::InvalidData,
        "oversized VarInt",
    ))
}

fn write_minecraft_string(buf: &mut Vec<u8>, s: &str) {
    write_varint(buf, s.len() as i32);
    buf.extend_from_slice(s.as_bytes());
}

fn frame_packet(payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(5 + payload.len());
    write_varint(&mut out, payload.len() as i32);
    out.extend_from_slice(payload);
    out
}

async fn read_packet(stream: &mut TcpStream) -> Result<Vec<u8>, std::io::Error> {
    // Read VarInt length byte by byte
    let mut length: u32 = 0;
    for i in 0..5 {
        let mut b = [0u8; 1];
        stream.read_exact(&mut b).await?;
        let byte = b[0];
        if i == 4 && byte > 15 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "oversized packet VarInt",
            ));
        }
        length |= ((byte & 0x7F) as u32) << (7 * i);
        if (byte & 0x80) == 0 {
            break;
        }
    }
    let length = length as usize;
    if length == 0 || length > MINECRAFT_PACKET_LIMIT {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "invalid packet length",
        ));
    }
    let mut buf = vec![0u8; length];
    stream.read_exact(&mut buf).await?;
    Ok(buf)
}

fn truncate_server_text(input: &str, limit: usize) -> String {
    let mut clean = String::new();
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '§' {
            let _ = chars.next(); // Skip formatting code
            continue;
        }
        if !c.is_control() || c == '\n' {
            clean.push(c);
            if clean.chars().count() >= limit {
                break;
            }
        }
    }
    clean.trim().to_string()
}

fn parse_server_description(raw: &serde_json::Value) -> String {
    let mut text = String::new();
    fn visit(v: &serde_json::Value, text: &mut String, depth: usize) {
        if depth > 16 || text.len() > 2048 {
            return;
        }
        match v {
            serde_json::Value::String(s) => text.push_str(s),
            serde_json::Value::Array(arr) => {
                for item in arr {
                    visit(item, text, depth + 1);
                }
            }
            serde_json::Value::Object(map) => {
                if let Some(t) = map.get("text") {
                    visit(t, text, depth + 1);
                } else if let Some(tr) = map.get("translate") {
                    visit(tr, text, depth + 1);
                }
                if let Some(extra) = map.get("extra") {
                    visit(extra, text, depth + 1);
                }
            }
            _ => {}
        }
    }
    visit(raw, &mut text, 0);
    truncate_server_text(&text, 512)
}

fn validate_server_icon(favicon: &str) -> String {
    let prefix = "data:image/png;base64,";
    if !favicon.starts_with(prefix) || favicon.len() > 128 * 1024 {
        return String::new();
    }
    let b64 = &favicon[prefix.len()..];
    let cleaned: String = b64.chars().filter(|c| !c.is_whitespace()).collect();
    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(&cleaned) {
        if let Ok(img) = image::load_from_memory(&bytes) {
            if img.width() == 64 && img.height() == 64 {
                return format!("{}{}", prefix, cleaned);
            }
        }
    }
    String::new()
}

struct StatusCacheEntry {
    status: MinecraftServerStatus,
    expires_at: Instant,
}

static STATUS_CACHE: OnceLock<Mutex<HashMap<String, StatusCacheEntry>>> = OnceLock::new();
static PING_SEMAPHORE: OnceLock<Semaphore> = OnceLock::new();

fn status_cache() -> &'static Mutex<HashMap<String, StatusCacheEntry>> {
    STATUS_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

const MAX_CACHED_STATUSES: usize = 64;

fn cache_status(
    cache: &mut HashMap<String, StatusCacheEntry>,
    address: String,
    status: MinecraftServerStatus,
    now: Instant,
) {
    cache.retain(|_, entry| entry.expires_at > now);
    if cache.len() >= MAX_CACHED_STATUSES && !cache.contains_key(&address) {
        let oldest = cache
            .iter()
            .min_by_key(|(_, entry)| entry.expires_at)
            .map(|(key, _)| key.clone());
        if let Some(key) = oldest {
            cache.remove(&key);
        }
    }
    cache.insert(
        address,
        StatusCacheEntry {
            status,
            expires_at: now + Duration::from_secs(15),
        },
    );
}

fn ping_semaphore() -> &'static Semaphore {
    PING_SEMAPHORE.get_or_init(|| Semaphore::new(24))
}

#[tauri::command]
pub async fn ping_minecraft_server(address: String) -> Result<MinecraftServerStatus, String> {
    let parsed_addr = parse_minecraft_server_address(&address)?;
    let canonical = parsed_addr.canonical();

    let is_loopback = if let Ok(ip) = parsed_addr.host.parse::<IpAddr>() {
        ip.is_loopback()
    } else {
        false
    };

    if !is_loopback {
        if let Ok(cache) = status_cache().lock() {
            if let Some(entry) = cache.get(&canonical) {
                if Instant::now() < entry.expires_at {
                    return Ok(entry.status.clone());
                }
            }
        }
    }

    let _permit =
        match tokio::time::timeout(Duration::from_millis(2600), ping_semaphore().acquire()).await {
            Ok(Ok(p)) => p,
            _ => {
                return Ok(MinecraftServerStatus {
                    address: canonical,
                    online: false,
                    latency_ms: 0,
                    players_online: 0,
                    players_max: 0,
                    version: String::new(),
                    description: String::new(),
                    icon_data_url: String::new(),
                    error: Some("server.busy".to_string()),
                });
            }
        };

    let protocol = if is_loopback {
        -1
    } else {
        MINECRAFT_LIVE_PROTOCOL
    };
    let host = parsed_addr.host.clone();
    let port = parsed_addr.port;

    let ping_future = async {
        let socket_addrs = match tokio::net::lookup_host((host.as_str(), port)).await {
            Ok(addrs) => addrs.collect::<Vec<SocketAddr>>(),
            Err(_) => {
                return MinecraftServerStatus {
                    address: canonical.clone(),
                    online: false,
                    latency_ms: 0,
                    players_online: 0,
                    players_max: 0,
                    version: String::new(),
                    description: String::new(),
                    icon_data_url: String::new(),
                    error: Some("server.offline".to_string()),
                };
            }
        };

        let mut stream = match tokio::time::timeout(
            Duration::from_millis(1700),
            TcpStream::connect(socket_addrs.as_slice()),
        )
        .await
        {
            Ok(Ok(s)) => s,
            _ => {
                return MinecraftServerStatus {
                    address: canonical.clone(),
                    online: false,
                    latency_ms: 0,
                    players_online: 0,
                    players_max: 0,
                    version: String::new(),
                    description: String::new(),
                    icon_data_url: String::new(),
                    error: Some("server.offline".to_string()),
                };
            }
        };

        let status_started = Instant::now();

        // 1. Handshake
        let mut handshake = Vec::new();
        write_varint(&mut handshake, 0); // packet id
        write_varint(&mut handshake, protocol);
        write_minecraft_string(&mut handshake, &host);
        handshake.extend_from_slice(&port.to_be_bytes());
        write_varint(&mut handshake, 1); // next state: status

        if stream.write_all(&frame_packet(&handshake)).await.is_err() {
            return MinecraftServerStatus {
                address: canonical.clone(),
                online: false,
                latency_ms: 0,
                players_online: 0,
                players_max: 0,
                version: String::new(),
                description: String::new(),
                icon_data_url: String::new(),
                error: Some("server.connectionFailed".to_string()),
            };
        }

        // 2. Status Request
        let mut req = Vec::new();
        write_varint(&mut req, 0);
        if stream.write_all(&frame_packet(&req)).await.is_err() {
            return MinecraftServerStatus {
                address: canonical.clone(),
                online: false,
                latency_ms: 0,
                players_online: 0,
                players_max: 0,
                version: String::new(),
                description: String::new(),
                icon_data_url: String::new(),
                error: Some("server.connectionFailed".to_string()),
            };
        }

        // 3. Status Response
        let resp_data =
            match tokio::time::timeout(Duration::from_millis(1500), read_packet(&mut stream)).await
            {
                Ok(Ok(data)) => data,
                _ => {
                    return MinecraftServerStatus {
                        address: canonical.clone(),
                        online: false,
                        latency_ms: 0,
                        players_online: 0,
                        players_max: 0,
                        version: String::new(),
                        description: String::new(),
                        icon_data_url: String::new(),
                        error: Some("server.invalidResponse".to_string()),
                    };
                }
            };

        let mut cursor = Cursor::new(&resp_data);
        let packet_id = read_varint(&mut cursor).unwrap_or(-1);
        if packet_id != 0 {
            return MinecraftServerStatus {
                address: canonical.clone(),
                online: false,
                latency_ms: 0,
                players_online: 0,
                players_max: 0,
                version: String::new(),
                description: String::new(),
                icon_data_url: String::new(),
                error: Some("server.invalidResponse".to_string()),
            };
        }

        let json_len = read_varint(&mut cursor).unwrap_or(0) as usize;
        let pos = cursor.position() as usize;
        if json_len == 0 || pos + json_len > resp_data.len() {
            return MinecraftServerStatus {
                address: canonical.clone(),
                online: false,
                latency_ms: 0,
                players_online: 0,
                players_max: 0,
                version: String::new(),
                description: String::new(),
                icon_data_url: String::new(),
                error: Some("server.invalidResponse".to_string()),
            };
        }

        let json_str = match std::str::from_utf8(&resp_data[pos..pos + json_len]) {
            Ok(s) => s,
            Err(_) => {
                return MinecraftServerStatus {
                    address: canonical.clone(),
                    online: false,
                    latency_ms: 0,
                    players_online: 0,
                    players_max: 0,
                    version: String::new(),
                    description: String::new(),
                    icon_data_url: String::new(),
                    error: Some("server.invalidResponse".to_string()),
                };
            }
        };

        let parsed: serde_json::Value = match serde_json::from_str(json_str) {
            Ok(v) => v,
            Err(_) => {
                return MinecraftServerStatus {
                    address: canonical.clone(),
                    online: false,
                    latency_ms: 0,
                    players_online: 0,
                    players_max: 0,
                    version: String::new(),
                    description: String::new(),
                    icon_data_url: String::new(),
                    error: Some("server.invalidResponse".to_string()),
                };
            }
        };

        let status_latency = status_started.elapsed().as_millis() as i64;

        let version_name = parsed
            .get("version")
            .and_then(|v| v.get("name"))
            .and_then(|n| n.as_str())
            .unwrap_or("");
        let players_online = parsed
            .get("players")
            .and_then(|p| p.get("online"))
            .and_then(|o| o.as_i64())
            .unwrap_or(0) as i32;
        let players_max = parsed
            .get("players")
            .and_then(|p| p.get("max"))
            .and_then(|m| m.as_i64())
            .unwrap_or(0) as i32;
        let desc = parsed
            .get("description")
            .map(parse_server_description)
            .unwrap_or_default();
        let icon = parsed
            .get("favicon")
            .and_then(|f| f.as_str())
            .map(validate_server_icon)
            .unwrap_or_default();

        // 4. Ping-Pong Step
        let ping_start = Instant::now();
        let mut ping_pkt = Vec::new();
        write_varint(&mut ping_pkt, 1);
        let request_id = SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(12345);
        ping_pkt.extend_from_slice(&request_id.to_be_bytes());

        let mut latency_ms = status_latency;
        if stream.write_all(&frame_packet(&ping_pkt)).await.is_ok() {
            if let Ok(Ok(pong_data)) =
                tokio::time::timeout(Duration::from_millis(450), read_packet(&mut stream)).await
            {
                let mut pcursor = Cursor::new(&pong_data);
                if read_varint(&mut pcursor).unwrap_or(-1) == 1 {
                    let mut id_buf = [0u8; 8];
                    if std::io::Read::read_exact(&mut pcursor, &mut id_buf).is_ok() {
                        if u64::from_be_bytes(id_buf) == request_id {
                            latency_ms = ping_start.elapsed().as_millis() as i64;
                        }
                    }
                }
            }
        }

        MinecraftServerStatus {
            address: canonical.clone(),
            online: true,
            latency_ms,
            players_online,
            players_max,
            version: truncate_server_text(version_name, 100),
            description: desc,
            icon_data_url: icon,
            error: None,
        }
    };

    let result = tokio::time::timeout(Duration::from_millis(2600), ping_future)
        .await
        .unwrap_or_else(|_| MinecraftServerStatus {
            address: canonical.clone(),
            online: false,
            latency_ms: 0,
            players_online: 0,
            players_max: 0,
            version: String::new(),
            description: String::new(),
            icon_data_url: String::new(),
            error: Some("server.offline".to_string()),
        });

    if result.online && !is_loopback {
        if let Ok(mut cache) = status_cache().lock() {
            cache_status(&mut cache, canonical, result.clone(), Instant::now());
        }
    }

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_cache_prunes_expired_servers_and_limits_live_icons() {
        let mut cache = HashMap::new();
        let start = Instant::now();
        let status = MinecraftServerStatus {
            address: String::new(),
            online: true,
            latency_ms: 1,
            players_online: 0,
            players_max: 10,
            version: String::new(),
            description: String::new(),
            icon_data_url: "icon".into(),
            error: None,
        };
        for i in 0..=MAX_CACHED_STATUSES {
            cache_status(
                &mut cache,
                i.to_string(),
                status.clone(),
                start + Duration::from_millis(i as u64),
            );
        }
        assert_eq!(cache.len(), MAX_CACHED_STATUSES);
        assert!(!cache.contains_key("0"));
        cache_status(
            &mut cache,
            "2".into(),
            status.clone(),
            start + Duration::from_secs(1),
        );
        assert_eq!(cache.len(), MAX_CACHED_STATUSES);
        cache_status(
            &mut cache,
            "new".into(),
            status,
            start + Duration::from_secs(16),
        );
        assert_eq!(cache.len(), 1);
        assert!(cache.contains_key("new"));
    }

    #[test]
    fn shared_server_parser_formats_ipv6_with_brackets() {
        let addr = parse_minecraft_server_address("[::1]:25565").unwrap();
        assert_eq!(addr.canonical(), "[::1]:25565");
        let bare = parse_minecraft_server_address("[2001:db8::1]").unwrap();
        assert_eq!(bare.canonical(), "[2001:db8::1]:25565");
    }
}
