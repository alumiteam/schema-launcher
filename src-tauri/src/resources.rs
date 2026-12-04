use crate::error::coded_error;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceSnapshot {
    pub supported: bool,
    pub cpu_percent: f64,
    #[serde(rename = "javaCpuPercent")]
    pub java_cpu_percent: f64,
    #[serde(rename = "javaResidentMB")]
    pub java_resident_mb: f64,
    #[serde(rename = "allocatedMB")]
    pub allocated_mb: u32,
    #[serde(rename = "systemRAMPercent")]
    pub system_ram_percent: f64,
    pub process_alive: bool,
    pub status: String,
    pub observed_at: String,
}

#[derive(Debug, Clone, Default)]
pub struct ResourceCounters {
    pub supported: bool,
    pub total: u64,
    pub idle: u64,
    pub process: u64,
    pub creation: u64,
    pub resident: u64,
    pub ram_load: f64,
    pub alive: bool,
}

#[derive(Debug, Clone)]
struct TrackedJavaProcess {
    memory_mb: u32,
    previous: Option<ResourceCounters>,
}

#[derive(Default)]
pub struct ResourceMonitorState {
    java_processes: Mutex<HashMap<u32, TrackedJavaProcess>>,
    host_previous: Mutex<Option<ResourceCounters>>,
}

impl ResourceMonitorState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn track_java_process(&self, pid: u32, memory_mb: u32) {
        if let Ok(mut map) = self.java_processes.lock() {
            map.insert(
                pid,
                TrackedJavaProcess {
                    memory_mb,
                    previous: None,
                },
            );
        }
    }

    pub fn forget_java_process(&self, pid: u32) {
        if let Ok(mut map) = self.java_processes.lock() {
            map.remove(&pid);
        }
    }
}

pub fn bounded_percent(value: f64) -> f64 {
    if value.is_nan() || value.is_infinite() {
        return 0.0;
    }
    (value.clamp(0.0, 100.0) * 10.0).round() / 10.0
}

pub fn resource_snapshot_from_counters(
    current: &ResourceCounters,
    previous: Option<&ResourceCounters>,
    memory_mb: u32,
    pid: u32,
) -> ResourceSnapshot {
    let mut result = ResourceSnapshot {
        supported: current.supported,
        allocated_mb: memory_mb,
        java_resident_mb: (current.resident as f64) / (1024.0 * 1024.0),
        system_ram_percent: bounded_percent(current.ram_load),
        process_alive: current.alive && pid > 0,
        observed_at: Utc::now().to_rfc3339(),
        status: "unavailable".to_string(),
        cpu_percent: 0.0,
        java_cpu_percent: 0.0,
    };

    if !current.supported {
        return result;
    }

    result.status = "sampling".to_string();

    if let Some(prev) = previous {
        if current.total > prev.total && current.idle >= prev.idle {
            let total_diff = current.total - prev.total;
            let idle_diff = current.idle - prev.idle;
            if idle_diff <= total_diff {
                result.cpu_percent =
                    bounded_percent(100.0 * (total_diff - idle_diff) as f64 / total_diff as f64);
                result.status = "normal".to_string();
            }
            if result.process_alive
                && prev.alive
                && current.creation == prev.creation
                && current.process >= prev.process
            {
                result.java_cpu_percent =
                    bounded_percent(100.0 * (current.process - prev.process) as f64 / total_diff as f64);
            }
        }
    }

    if result.cpu_percent >= 90.0 || result.system_ram_percent >= 90.0 {
        result.status = "pressure".to_string();
    } else if pid > 0 && !result.process_alive {
        result.status = "idle".to_string();
    }

    result
}

#[cfg(windows)]
fn filetime_ticks(ft: windows::Win32::Foundation::FILETIME) -> u64 {
    ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
}

#[cfg(windows)]
pub fn read_resource_counters(pid: u32) -> Result<ResourceCounters, std::io::Error> {
    use windows::Win32::Foundation::{CloseHandle, FILETIME};
    use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    use windows::Win32::System::Threading::{
        GetExitCodeProcess, GetProcessTimes, GetSystemTimes, OpenProcess,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    unsafe {
        let mut idle = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();

        if GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)).is_err() {
            return Err(std::io::Error::last_os_error());
        }

        let mut result = ResourceCounters {
            supported: true,
            total: filetime_ticks(kernel) + filetime_ticks(user),
            idle: filetime_ticks(idle),
            ..Default::default()
        };

        let mut mem_status = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        if GlobalMemoryStatusEx(&mut mem_status).is_ok() {
            result.ram_load = mem_status.dwMemoryLoad as f64;
        }

        if pid == 0 {
            return Ok(result);
        }

        let handle = match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            Ok(h) => h,
            Err(_) => {
                // Process may have exited or invalid parameter
                return Ok(result);
            }
        };

        let mut exit_code: u32 = 0;
        if GetExitCodeProcess(handle, &mut exit_code).is_err() {
            let _ = CloseHandle(handle);
            return Ok(result);
        }

        if exit_code != 259 {
            // STILL_ACTIVE is 259
            let _ = CloseHandle(handle);
            return Ok(result);
        }

        let mut creation = FILETIME::default();
        let mut exit = FILETIME::default();
        let mut proc_kernel = FILETIME::default();
        let mut proc_user = FILETIME::default();

        if GetProcessTimes(
            handle,
            &mut creation,
            &mut exit,
            &mut proc_kernel,
            &mut proc_user,
        )
        .is_err()
        {
            let _ = CloseHandle(handle);
            return Ok(result);
        }

        let mut pmc = PROCESS_MEMORY_COUNTERS {
            cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
            ..Default::default()
        };

        if K32GetProcessMemoryInfo(
            handle,
            &mut pmc,
            std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
        )
        .as_bool()
        {
            result.resident = pmc.WorkingSetSize as u64;
        }

        let _ = CloseHandle(handle);

        result.creation = filetime_ticks(creation);
        result.process = filetime_ticks(proc_kernel) + filetime_ticks(proc_user);
        result.alive = true;

        Ok(result)
    }
}

#[cfg(not(windows))]
pub fn read_resource_counters(_pid: u32) -> Result<ResourceCounters, std::io::Error> {
    Ok(ResourceCounters::default())
}

#[tauri::command]
pub async fn get_resource_snapshot(
    state: tauri::State<'_, ResourceMonitorState>,
    pid: i64,
    memory_mb: i64,
) -> Result<ResourceSnapshot, String> {
    if memory_mb < 512 || memory_mb > 65536 {
        return Err(coded_error(
            "resources.memoryInvalid",
            "allocated memory must be between 512 and 65536 MB",
            None,
        ));
    }

    if pid < 0 {
        return Err(coded_error(
            "resources.untrackedProcess",
            "monitoring is limited to Minecraft processes started by Schema",
            None,
        ));
    }

    let pid_u32 = pid as u32;
    let effective_memory_mb: u32;
    let previous: Option<ResourceCounters>;

    if pid_u32 == 0 {
        effective_memory_mb = memory_mb as u32;
        let current = read_resource_counters(0).map_err(|e| {
            coded_error("resources.readFailed", "could not read resource counters", Some(&e.to_string()))
        })?;
        let mut host_prev_guard = state
            .host_previous
            .lock()
            .map_err(|_| coded_error("resources.lock", "resource lock poisoned", None))?;
        previous = host_prev_guard.clone();
        *host_prev_guard = Some(current.clone());
        return Ok(resource_snapshot_from_counters(&current, previous.as_ref(), effective_memory_mb, 0));
    }

    let mut map_guard = state
        .java_processes
        .lock()
        .map_err(|_| coded_error("resources.lock", "resource lock poisoned", None))?;

    let tracked = map_guard.get_mut(&pid_u32).ok_or_else(|| {
        coded_error(
            "resources.untrackedProcess",
            "monitoring is limited to Minecraft processes started by Schema",
            None,
        )
    })?;

    effective_memory_mb = tracked.memory_mb;
    previous = tracked.previous.clone();

    let current = read_resource_counters(pid_u32).map_err(|e| {
        coded_error("resources.readFailed", "could not read resource counters", Some(&e.to_string()))
    })?;

    tracked.previous = Some(current.clone());

    Ok(resource_snapshot_from_counters(
        &current,
        previous.as_ref(),
        effective_memory_mb,
        pid_u32,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resource_counters_report_measured_cpu_and_resident() {
        let prev = ResourceCounters {
            supported: true,
            total: 1000,
            idle: 700,
            process: 40,
            creation: 123,
            alive: true,
            ..Default::default()
        };
        let curr = ResourceCounters {
            supported: true,
            total: 2000,
            idle: 1200,
            process: 140,
            creation: 123,
            alive: true,
            resident: 600 * 1024 * 1024,
            ram_load: 63.0,
        };
        let res = resource_snapshot_from_counters(&curr, Some(&prev), 512, 4);
        assert_eq!(res.cpu_percent, 50.0);
        assert_eq!(res.java_cpu_percent, 10.0);
        assert_eq!(res.java_resident_mb, 600.0);
        assert_eq!(res.allocated_mb, 512);
        assert_eq!(res.system_ram_percent, 63.0);
        assert!(res.process_alive);
        assert_eq!(res.status, "normal");
    }

    #[test]
    fn test_resource_counters_handle_sampling_resets_and_pid_reuse() {
        let curr = ResourceCounters {
            supported: true,
            total: 100,
            idle: 50,
            process: 20,
            creation: 3,
            alive: true,
            ..Default::default()
        };
        let first = resource_snapshot_from_counters(&curr, None, 4096, 10);
        assert_eq!(first.status, "sampling");
        assert_eq!(first.cpu_percent, 0.0);

        let prev_counter_reset = ResourceCounters {
            supported: true,
            total: 110,
            idle: 80,
            process: 999,
            creation: 1,
            alive: true,
            ..Default::default()
        };
        let reset_res = resource_snapshot_from_counters(&curr, Some(&prev_counter_reset), 4096, 10);
        assert_eq!(reset_res.java_cpu_percent, 0.0);
        assert_eq!(reset_res.cpu_percent, 0.0);

        let prev_pid_reuse = ResourceCounters {
            supported: true,
            total: 90,
            idle: 49,
            process: 1,
            creation: 1,
            alive: true,
            ..Default::default()
        };
        let reuse_res = resource_snapshot_from_counters(&curr, Some(&prev_pid_reuse), 4096, 10);
        assert_eq!(reuse_res.java_cpu_percent, 0.0);
    }

    #[test]
    fn test_resource_pressure_is_host_contention() {
        let prev = ResourceCounters {
            supported: true,
            total: 100,
            idle: 50,
            ..Default::default()
        };
        let mut curr = ResourceCounters {
            supported: true,
            total: 200,
            idle: 55,
            ..Default::default()
        };
        let res = resource_snapshot_from_counters(&curr, Some(&prev), 2048, 0);
        assert_eq!(res.status, "pressure");
        assert_eq!(res.cpu_percent, 95.0);

        curr.idle = 100;
        curr.ram_load = 94.0;
        let res_ram = resource_snapshot_from_counters(&curr, Some(&prev), 2048, 0);
        assert_eq!(res_ram.status, "pressure");
        assert_eq!(res_ram.system_ram_percent, 94.0);
    }
}
