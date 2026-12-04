use crate::paths::clean_path;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;

pub fn canonical_console_directory(path: &Path) -> String {
    let resolved = fs::canonicalize(path).unwrap_or_else(|_| clean_path(path));
    let text = resolved.to_string_lossy();
    #[cfg(windows)]
    let normalized = text.strip_prefix(r"\\?\").unwrap_or(&text).to_lowercase();
    #[cfg(not(windows))]
    let normalized = text.into_owned();
    normalized
}

pub fn launcher_instance_id(config: &Path) -> String {
    let dir = config.parent().unwrap_or(config);
    let canonical = canonical_console_directory(dir);
    let digest = Sha256::digest(canonical.as_bytes());
    format!("schema-launcher-{}", hex::encode(digest))
}

pub enum SingleInstanceAcquisition {
    Primary(SingleInstanceGuard),
    Secondary,
}

#[cfg(windows)]
mod platform {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::time::Duration;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::windows::named_pipe::{ClientOptions, ServerOptions};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE,
    };
    use windows::Win32::System::Threading::CreateMutexW;

    pub struct SingleInstanceGuard {
        handle: HANDLE,
        pipe_name: String,
    }

    // Win32 mutex handle can be closed cleanly on drop from the owning process.
    unsafe impl Send for SingleInstanceGuard {}
    unsafe impl Sync for SingleInstanceGuard {}

    impl Drop for SingleInstanceGuard {
        fn drop(&mut self) {
            if !self.handle.is_invalid() {
                unsafe {
                    let _ = CloseHandle(self.handle);
                }
            }
        }
    }

    fn pipe_path(id: &str) -> String {
        format!(r"\\.\pipe\schema-activate-{id}")
    }

    pub fn acquire(id: &str) -> Result<super::SingleInstanceAcquisition, String> {
        let mutex_name: Vec<u16> = OsStr::new(&format!("schema-startup-{id}"))
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let handle = unsafe { CreateMutexW(None, false, PCWSTR(mutex_name.as_ptr())) }
            .map_err(|e| format!("create single-instance mutex: {e}"))?;
        let already_exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        if already_exists {
            unsafe {
                let _ = CloseHandle(handle);
            }
            notify_primary(&pipe_path(id));
            return Ok(super::SingleInstanceAcquisition::Secondary);
        }
        Ok(super::SingleInstanceAcquisition::Primary(
            SingleInstanceGuard {
                handle,
                pipe_name: pipe_path(id),
            },
        ))
    }

    fn notify_primary(pipe: &str) {
        let Ok(rt) = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        else {
            return;
        };
        rt.block_on(async {
            for _ in 0..10 {
                match ClientOptions::new().open(pipe) {
                    Ok(mut client) => {
                        let _ = client.write_all(b"show\n").await;
                        let _ = client.flush().await;
                        return;
                    }
                    Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
                }
            }
        });
    }

    pub fn spawn_listener(guard: &SingleInstanceGuard, app: tauri::AppHandle) {
        let pipe = guard.pipe_name.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let Ok(mut server) = ServerOptions::new().create(&pipe) else {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    continue;
                };
                if server.connect().await.is_ok() {
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let mut buf = [0u8; 32];
                        if let Ok(n) = server.read(&mut buf).await {
                            if n == 0 || std::str::from_utf8(&buf[..n]).unwrap_or("").contains("show") {
                                crate::background::show_launcher_window(&app_clone);
                            }
                        }
                    });
                }
            }
        });
    }
}

#[cfg(any(unix, test))]
pub fn unix_socket_name(id: &str) -> String {
    let short: String = id
        .strip_prefix("schema-launcher-")
        .unwrap_or(id)
        .chars()
        .take(20)
        .collect();
    format!("schema-{short}.sock")
}

#[cfg(unix)]
mod platform {
    use std::fs::{self, File, OpenOptions, TryLockError};
    use std::io::{ErrorKind, Read, Write};
    use std::os::unix::net::{UnixListener, UnixStream};
    use std::os::unix::fs::OpenOptionsExt;
    use std::path::PathBuf;
    use std::sync::Mutex;
    use std::time::Duration;

    pub struct SingleInstanceGuard {
        _lock: File,
        sock_path: PathBuf,
        listener: Mutex<Option<UnixListener>>,
    }

    impl Drop for SingleInstanceGuard {
        fn drop(&mut self) {
            if let Ok(mut guard) = self.listener.lock() {
                guard.take();
            }
            let _ = fs::remove_file(&self.sock_path);
        }
    }

    fn notify_primary(sock_path: &PathBuf) -> bool {
        let Ok(mut stream) = UnixStream::connect(sock_path) else {
            return false;
        };
        let _ = stream.write_all(b"show\n");
        let _ = stream.flush();
        true
    }

    pub fn acquire(id: &str) -> Result<super::SingleInstanceAcquisition, String> {
        let sock_path = std::env::temp_dir().join(super::unix_socket_name(id));
        // Keep the lock file in place so all processes lock the same inode.
        let lock = OpenOptions::new().read(true).write(true).create(true).truncate(false)
            .mode(0o600)
            .open(sock_path.with_extension("lock"))
            .map_err(|err| format!("open single-instance lock: {err}"))?;
        for _ in 0..50 {
            match lock.try_lock() {
                Ok(()) => {
                    // A previous build may be listening without taking the file lock.
                    if notify_primary(&sock_path) {
                        return Ok(super::SingleInstanceAcquisition::Secondary);
                    }
                    match fs::remove_file(&sock_path) {
                        Ok(()) => {},
                        Err(err) if err.kind() == ErrorKind::NotFound => {},
                        Err(err) => return Err(format!("remove stale single-instance socket: {err}")),
                    }
                    let listener = UnixListener::bind(&sock_path)
                        .map_err(|err| format!("create single-instance socket: {err}"))?;
                    return Ok(super::SingleInstanceAcquisition::Primary(SingleInstanceGuard {
                        _lock: lock,
                        sock_path,
                        listener: Mutex::new(Some(listener)),
                    }));
                }
                Err(TryLockError::WouldBlock) if notify_primary(&sock_path) => {
                    return Ok(super::SingleInstanceAcquisition::Secondary);
                }
                Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(20)),
                Err(TryLockError::Error(err)) => return Err(format!("lock single-instance file: {err}")),
            }
        }
        Err("primary launcher did not open its notification socket".to_string())
    }

    pub fn spawn_listener(guard: &SingleInstanceGuard, app: tauri::AppHandle) {
        let Some(listener) = guard.listener.lock().ok().and_then(|mut g| g.take()) else {
            return;
        };
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut client) = stream else {
                    break;
                };
                let _ = client.set_read_timeout(Some(Duration::from_millis(500)));
                let mut buf = [0u8; 32];
                let n = client.read(&mut buf).unwrap_or(0);
                if n == 0 || std::str::from_utf8(&buf[..n]).unwrap_or("").contains("show") {
                    crate::background::show_launcher_window(&app);
                }
            }
        });
    }
}

pub use platform::{acquire, spawn_listener, SingleInstanceGuard};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_instance_id_matches_sha256_contract() {
        let id1 = launcher_instance_id(Path::new("/tmp/SchemaLauncher/schema.json"));
        let id2 = launcher_instance_id(Path::new("/tmp/SchemaLauncher/schema.json"));
        assert!(id1.starts_with("schema-launcher-"));
        assert_eq!(id1.len(), "schema-launcher-".len() + 64);
        assert_eq!(id1, id2);
    }

    #[cfg(windows)]
    #[test]
    fn windows_mutex_blocks_duplicate_primary() {
        let test_id = format!("schema-test-lock-{}", std::process::id());
        let first = acquire(&test_id).unwrap();
        let SingleInstanceAcquisition::Primary(guard) = first else {
            panic!("first acquire should succeed");
        };
        let second = acquire(&test_id).unwrap();
        assert!(matches!(second, SingleInstanceAcquisition::Secondary));
        drop(guard);
        let third = acquire(&test_id).unwrap();
        assert!(matches!(third, SingleInstanceAcquisition::Primary(_)));
    }

    #[test]
    fn unix_socket_name_stays_compact_for_macos_path_limits() {
        let id = launcher_instance_id(Path::new("/Users/tester/Application Support/SchemaLauncher/schema.json"));
        let sock = unix_socket_name(&id);
        assert!(sock.starts_with("schema-"));
        assert!(sock.ends_with(".sock"));
        assert!(sock.len() <= 32);
    }

    #[cfg(unix)]
    #[test]
    fn simultaneous_unix_starts_have_one_primary() {
        use std::sync::Barrier;
        let mut suffix = [0; 6];
        getrandom::fill(&mut suffix).unwrap();
        let id = format!("test-{}", hex::encode(suffix));
        let barrier = Barrier::new(2);
        std::thread::scope(|scope| {
            let first = scope.spawn(|| {
                barrier.wait();
                acquire(&id).unwrap()
            });
            barrier.wait();
            let second = acquire(&id).unwrap();
            let first = first.join().unwrap();
            assert_ne!(
                matches!(first, SingleInstanceAcquisition::Primary(_)),
                matches!(second, SingleInstanceAcquisition::Primary(_)),
            );
        });
        let lock_path = std::env::temp_dir().join(unix_socket_name(&id)).with_extension("lock");
        std::fs::remove_file(lock_path).unwrap();
    }
}
