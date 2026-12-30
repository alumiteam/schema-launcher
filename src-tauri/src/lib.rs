#![allow(
    clippy::too_many_arguments,
    clippy::type_complexity,
    clippy::await_holding_lock,
    clippy::result_large_err
)]

pub mod adventure;
pub mod appearance;
mod local_ai;
mod local_ai_docs;
mod youtube;
mod launcher_update;
pub mod audio;
pub mod auth;
pub mod auto_tune;
pub mod background;
pub mod catalog;
pub mod clipboard;
pub mod config;
pub mod console;
pub mod crash;
pub mod credentials;
pub mod developer_mode;
pub mod dialogs;
pub mod discord;
pub mod downloads;
pub mod error;
pub mod horizon;
pub mod instance_content;
pub mod java;
pub mod launch;
pub mod maintenance;
pub mod minecraft;
pub mod mod_conflicts;
mod modpack_transfer;
pub mod network;
pub mod paths;
pub mod protocol;
pub mod resources;
pub mod screenshots;
pub mod servers;
pub mod single_instance;
pub mod skins;
pub mod tray;
pub mod welcome_window;
pub mod widget_studio;
pub mod worlds;
pub mod zip_safety;

use std::sync::{Arc, Mutex};
use tauri::{LogicalSize, Manager, Size, Theme};

#[tauri::command]
fn get_platform() -> &'static str {
    java::platform_id()
}

pub fn shell_open_os(target: &std::ffi::OsStr) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows::core::{w, PCWSTR};
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let wide: Vec<u16> = target.encode_wide().chain(std::iter::once(0)).collect();
        let res = unsafe {
            ShellExecuteW(
                None,
                w!("open"),
                PCWSTR(wide.as_ptr()),
                None,
                None,
                SW_SHOWNORMAL,
            )
        };
        if (res.0 as isize) <= 32 {
            return Err(format!("ShellExecuteW failed with code {}", res.0 as isize));
        }
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        #[cfg(target_os = "macos")]
        let program = "open";
        #[cfg(not(target_os = "macos"))]
        let program = "xdg-open";

        let mut child = std::process::Command::new(program)
            .arg(target)
            .spawn()
            .map_err(|e| format!("failed to open target: {e}"))?;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }
}

pub fn open_url_in_browser(url: &str) -> Result<(), String> {
    let parsed = url.trim();
    if !(parsed.starts_with("https://") || parsed.starts_with("http://")) {
        return Err("unsupported external URL scheme".to_string());
    }
    shell_open_os(std::ffi::OsStr::new(parsed))
        .map_err(|e| format!("failed to open external URL: {e}"))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    open_url_in_browser(&url)
}

#[cfg(windows)]
pub fn configure_native_webview(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Settings3, ICoreWebView2Settings4, ICoreWebView2Settings5,
        ICoreWebView2Settings6, ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    };
    use windows::core::Interface;

    let _ = window.with_webview(|webview| unsafe {
        if let Ok(view) = webview.controller().CoreWebView2() {
            if let Ok(v19) = view.cast::<ICoreWebView2_19>() {
                let _ = v19.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW);
            }
            if let Ok(settings) = view.Settings() {
                let _ = settings.SetAreDefaultContextMenusEnabled(false);
                let _ = settings.SetIsStatusBarEnabled(false);
                let _ = settings.SetIsZoomControlEnabled(false);
                if let Ok(s3) = settings.cast::<ICoreWebView2Settings3>() {
                    let _ = s3.SetAreBrowserAcceleratorKeysEnabled(false);
                }
                if let Ok(s4) = settings.cast::<ICoreWebView2Settings4>() {
                    let _ = s4.SetIsGeneralAutofillEnabled(false);
                    let _ = s4.SetIsPasswordAutosaveEnabled(false);
                }
                if let Ok(s5) = settings.cast::<ICoreWebView2Settings5>() {
                    let _ = s5.SetIsPinchZoomEnabled(false);
                }
                if let Ok(s6) = settings.cast::<ICoreWebView2Settings6>() {
                    let _ = s6.SetIsSwipeNavigationEnabled(false);
                }
            }
        }
    });
}

#[cfg(not(windows))]
pub fn configure_native_webview(_window: &tauri::WebviewWindow) {}

fn restrict_widget_studio(
    commands: impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    move |invoke| {
        if invoke.message.webview_ref().label() == widget_studio::WIDGET_STUDIO_LABEL
            && !widget_studio::permits_command(invoke.message.command())
        {
            invoke.resolver.reject("Unavailable in Widget Studio");
            return true;
        }
        commands(invoke)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,CalculateNativeWinOcclusion,BackForwardCache,SpareRendererForSitePerProcess,Prerender2,GlobalMediaControls,AutofillServerCommunication,InterestFeedContentSuggestions --disable-background-networking --disable-component-update --disable-domain-reliability --disable-sync --renderer-process-limit=2",
        );
    }

    let config_file = match paths::config_path() {
        Ok(p) => p,
        Err(e) => {
            eprintln!("Schema Launcher configuration path error: {e}");
            std::process::exit(1);
        }
    };
    let instance_id = single_instance::launcher_instance_id(&config_file);
    let instance_guard = match single_instance::acquire(&instance_id) {
        Ok(single_instance::SingleInstanceAcquisition::Primary(guard)) => guard,
        Ok(single_instance::SingleInstanceAcquisition::Secondary) => return,
        Err(e) => {
            eprintln!("Schema Launcher single-instance error: {e}");
            std::process::exit(1);
        }
    };

    let mut cfg_state = config::ConfigState::default();
    let (initial_appearance, start_welcome) =
        appearance::initial_appearance_from_config(&mut cfg_state);

    let mut welcome_state = welcome_window::WelcomeWindowState::default();
    welcome_state.active = start_welcome;

    let app_appearance = initial_appearance.clone();
    let mut guard_slot = Some(instance_guard);

    tauri::Builder::default()
        .manage(local_ai::LocalAi::default())
        .manage(Arc::new(Mutex::new(cfg_state)))
        .manage(Mutex::new(credentials::AuthState::default()))
        .manage(Arc::new(auth::AuthRuntime::new()))
        .manage(Arc::new(java::JavaStatusCache::default()))
        .manage(Arc::new(downloads::InstallJobs::default()))
        .manage(Arc::new(minecraft::CatalogLock::default()))
        .manage(Arc::new(console::ConsoleManager::default()))
        .manage(modpack_transfer::TransferState::default())
        .manage(Mutex::new(welcome_state))
        .manage(Mutex::new(background::BackgroundState::default()))
        .manage(Mutex::new(tray::TrayState::default()))
        .manage(Mutex::new(appearance::AppearanceState {
            current: initial_appearance,
            applied: false,
        }))
        .manage(discord::DiscordState::default())
        .manage(resources::ResourceMonitorState::default())
        .manage(Arc::new(horizon::HorizonProcessState::default()))
        .register_asynchronous_uri_scheme_protocol("schema", |_, request, responder| {
            protocol::handle_schema_protocol(request, responder);
        })
        .setup(move |app| {
            if let Some(guard) = guard_slot.take() {
                single_instance::spawn_listener(&guard, app.handle().clone());
                app.manage(guard);
            }

            if let Some(window) = app.get_webview_window("main") {
                configure_native_webview(&window);
                if start_welcome {
                    let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(640.0, 540.0))));
                    let _ = window.set_size(Size::Logical(LogicalSize::new(760.0, 680.0)));
                    let _ = window.center();
                }
                let _ = window.set_title(appearance::window_title(&app_appearance.locale));
                let _ = window.set_theme(Some(if app_appearance.theme == "dark" {
                    Theme::Dark
                } else {
                    Theme::Light
                }));

                let _ = window.set_background_color(Some(appearance::appearance_background(
                    &app_appearance.theme,
                )));

                if let Ok(mut slot) = app.state::<Mutex<appearance::AppearanceState>>().lock() {
                    slot.applied = true;
                }
                let _ = window.show();
            }

            let tray_state = tray::init_tray(app.handle(), &app_appearance.locale);
            if let Ok(mut slot) = app.state::<Mutex<tray::TrayState>>().lock() {
                *slot = tray_state;
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == tray::MENU_LABEL
                && matches!(event, tauri::WindowEvent::Focused(false))
                && window.is_visible().unwrap_or(false)
            {
                let _ = window.destroy();
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    if background::hide_to_background_if_available(window.app_handle(), false) {
                        api.prevent_close();
                    } else if let Some(studio) = window
                        .app_handle()
                        .get_webview_window(widget_studio::WIDGET_STUDIO_LABEL)
                    {
                        let _ = studio.destroy();
                    }
                }
            }
        })
        .invoke_handler(restrict_widget_studio(tauri::generate_handler![
            modpack_transfer::preview_modpack_transfer,
            modpack_transfer::apply_modpack_transfer,
            launcher_update::check_launcher_update,
            launcher_update::install_launcher_update,
            get_platform,
            local_ai::local_ai_status,
            local_ai::local_ai_install,
            local_ai::local_ai_cancel,
            local_ai::local_ai_remove,
            local_ai::local_ai_chat,
            local_ai::search_quick_sources,
            local_ai::ai_api_save_config,
            local_ai::ai_api_test,
            youtube::youtube_view,
            open_external_url,
            clipboard::clipboard_set_text,
            config::load_config,
            config::save_config,
            maintenance::list_settings_backups,
            maintenance::create_settings_backup,
            maintenance::read_settings_backup,
            maintenance::delete_settings_backup,
            maintenance::get_image_cache_info,
            maintenance::clear_image_cache,
            credentials::get_integration_status,
            appearance::apply_appearance,
            welcome_window::set_welcome_window,
            background::show_launcher,
            background::quit_launcher,
            tray::tray_menu_action,
            background::close_launcher_after_launch,
            dialogs::select_game_directory,
            dialogs::select_java_executable,
            dialogs::open_game_directory,
            dialogs::open_launcher_directory,
            dialogs::open_instance_directory,
            java::get_java_status,
            java::install_java_runtime,
            java::cancel_java_runtime_install,
            auth::begin_microsoft_login,
            auth::open_microsoft_login,
            auth::cancel_microsoft_login,
            auth::complete_microsoft_login,
            auth::begin_alternative_login,
            auth::complete_alternative_login,
            auth::cancel_alternative_login,
            auth::remove_account_credentials,
            minecraft::fetch_minecraft_versions,
            minecraft::get_loader_minecraft_versions,
            minecraft::get_loader_versions,
            minecraft::install_instance,
            minecraft::cancel_install,
            minecraft::get_installed_instance,
            launch::launch_installed_minecraft,
            launch::launch_minecraft,
            console::get_game_console,
            console::stop_minecraft,
            console::copy_game_console,
            console::save_game_console,
            crash::analyze_game_crash,
            catalog::search_projects,
            catalog::get_project_details,
            catalog::get_project_versions,
            catalog::get_catalog_icon,
            catalog::fetch_schema_preset,
            catalog::install_catalog_project,
            catalog::cancel_catalog_install,
            catalog::import_modpack_archive,
            catalog::export_modpack_archive,
            instance_content::list_instance_content,
            instance_content::set_instance_content_enabled,
            instance_content::remove_instance_content,
            instance_content::delete_managed_instance,
            instance_content::import_instance_content,
            instance_content::open_instance_content_directory,
            instance_content::list_content_trash,
            instance_content::clear_content_trash,
            instance_content::restore_content_trash_item,
            instance_content::get_instance_content_icon,
            mod_conflicts::analyze_mod_conflicts,
            mod_conflicts::update_instance_mods,
            mod_conflicts::cancel_instance_mod_update,
            worlds::list_instance_worlds,
            worlds::open_instance_world_directory,
            worlds::import_instance_world,
            worlds::remove_instance_world,
            worlds::list_world_backups,
            worlds::create_world_backup,
            worlds::create_launch_world_backups,
            worlds::restore_world_backup,
            worlds::open_world_backups_directory,
            discord::set_discord_presence,
            discord::clear_discord_presence,
            servers::ping_minecraft_server,
            resources::get_resource_snapshot,
            adventure::get_adventure_passport,
            adventure::capture_adventure_chapter,
            developer_mode::get_developer_diagnostics,
            developer_mode::verify_developer_instance,
            developer_mode::preview_developer_launch,
            developer_mode::open_developer_directory,
            widget_studio::open_widget_studio,
            widget_studio::add_widget_from_studio,
            skins::get_profile_appearance,
            skins::upload_profile_skin,
            skins::reset_profile_skin,
            skins::set_profile_cape,
            skins::list_saved_skins,
            skins::save_skin_preset,
            skins::delete_skin_preset,
            screenshots::get_screenshots,
            screenshots::read_screenshot,
            screenshots::copy_screenshot,
            screenshots::upload_screenshot_to_imgur,
            auto_tune::get_hardware_benchmark,
            auto_tune::run_hardware_benchmark,
            auto_tune::get_auto_tune_profile,
            auto_tune::install_auto_tune_mods,
            audio::start_audio_visualizer,
            audio::stop_audio_visualizer,
            audio::get_audio_spectrum,
            audio::get_audio_media,
            audio::control_audio_media,
            audio::seek_audio_media,
            audio::get_audio_lyrics,
            horizon::get_horizon_status,
            horizon::fetch_horizon_releases,
            horizon::install_horizon_build,
            horizon::remove_horizon_build,
            horizon::prepare_horizon_resources,
            horizon::launch_horizon_client,
            horizon::select_horizon_folder,
            horizon::open_horizon_folder,
            horizon::list_horizon_content,
            horizon::import_horizon_content,
            horizon::set_horizon_content_stored,
            horizon::stop_horizon_process,
        ]))
        .build(tauri::generate_context!())
        .expect("error while building Schema Launcher")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                app_handle.state::<local_ai::LocalAi>().shutdown();
                background::shutdown_background_services(app_handle);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::get_platform;

    #[test]
    fn reports_known_platform() {
        let p = get_platform();
        assert!(matches!(p, "windows" | "darwin" | "linux"));
    }
}
