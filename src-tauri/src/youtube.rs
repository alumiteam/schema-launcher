use tauri::WebviewWindow;

const HOME: &str = "https://www.youtube.com/";

#[cfg(any(windows, test))]
fn permitted(url: &url::Url) -> bool {
    url.scheme() == "https"
        && url.port_or_known_default() == Some(443)
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(
            url.host_str(),
            Some(
                "www.youtube.com"
                    | "youtube.com"
                    | "m.youtube.com"
                    | "music.youtube.com"
                    | "youtu.be"
                    | "consent.youtube.com"
                    | "consent.google.com"
            )
        )
}

#[cfg(any(windows, test))]
fn resolve_query_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 500 {
        return None;
    }
    if let Ok(parsed) = url::Url::parse(trimmed) {
        if permitted(&parsed) {
            return Some(parsed.into());
        }
    }
    if [
        "www.youtube.com/",
        "youtube.com/",
        "m.youtube.com/",
        "music.youtube.com/",
        "youtu.be/",
    ]
    .iter()
    .any(|prefix| trimmed.starts_with(prefix))
    {
        if let Ok(parsed) = url::Url::parse(&format!("https://{trimmed}")) {
            if permitted(&parsed) {
                return Some(parsed.into());
            }
        }
    }
    url::Url::parse_with_params(
        "https://www.youtube.com/results",
        &[("search_query", trimmed)],
    )
    .ok()
    .map(Into::into)
}

#[cfg(any(windows, test))]
fn zoom_for_width(logical_width: f64) -> f64 {
    if logical_width >= 780.0 {
        1.0
    } else {
        (logical_width / 820.0).clamp(0.68, 0.94)
    }
}

#[tauri::command]
pub async fn youtube_view(
    window: WebviewWindow,
    bounds: Option<[f64; 4]>,
    content_bounds: Option<[f64; 4]>,
    action: Option<String>,
    query: Option<String>,
    theme: Option<String>,
    pause_media: Option<bool>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Unavailable outside the launcher".into());
    }
    #[cfg(windows)]
    return native::update(
        window,
        bounds,
        content_bounds,
        action,
        query,
        theme,
        pause_media.unwrap_or(true),
    )
    .await;
    #[cfg(not(windows))]
    {
        let _ = (bounds, content_bounds, query, theme, pause_media);
        if action.as_deref() == Some("external") {
            crate::open_url_in_browser(HOME)
        } else {
            Err("Embedded YouTube requires WebView2".into())
        }
    }
}

pub fn close_for_window(window: &WebviewWindow) {
    #[cfg(windows)]
    native::close_for_window(window);
    #[cfg(not(windows))]
    let _ = window;
}

#[cfg(windows)]
mod native {
    use super::{permitted, resolve_query_url, zoom_for_width, HOME};
    use std::{cell::{Cell, RefCell}, rc::Rc, sync::Once};
    use tauri::WebviewWindow;
    use tokio::sync::oneshot;
    use webview2_com::{
        take_pwstr, ContainsFullScreenElementChangedEventHandler,
        CreateCoreWebView2ControllerCompletedHandler, DOMContentLoadedEventHandler,
        ExecuteScriptCompletedHandler,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2, ICoreWebView2Controller, ICoreWebView2Controller2, ICoreWebView2_13,
            ICoreWebView2_19, ICoreWebView2_2, ICoreWebView2_8, COREWEBVIEW2_COLOR,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK,
            COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT,
        },
        NavigationStartingEventHandler, NewWindowRequestedEventHandler,
    };
    use windows::{
        core::{w, Interface, BOOL, HSTRING, PCWSTR, PWSTR},
        Win32::{
            Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
            UI::WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, DestroyWindow, GetClientRect, GetWindowLongW,
                RegisterClassExW, SetWindowLongW, SetWindowPos, ShowWindow, CS_HREDRAW, CS_VREDRAW,
                GWL_STYLE, HWND_TOP, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_HIDE, WINDOW_EX_STYLE,
                WNDCLASSEXW, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_VISIBLE,
            },
        },
    };

    #[derive(Clone, Copy)]
    struct Layout {
        host: RECT,
        content: RECT,
        zoom: f64,
    }

    #[derive(Clone)]
    struct HostedView {
        parent: HWND,
        host: HWND,
        controller: ICoreWebView2Controller,
        layout: Layout,
        fullscreen: bool,
        dark: bool,
    }

    thread_local! {
        static VIEW: RefCell<Option<HostedView>> = const { RefCell::new(None) };
        static PENDING_HOST: Cell<Option<HWND>> = const { Cell::new(None) };
    }

    unsafe extern "system" fn host_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    // Host WebView2 in its own child HWND raised to HWND_TOP so it renders above wry's main webview.
    pub(super) unsafe fn create_host(parent: HWND, rect: RECT) -> windows::core::Result<HWND> {
        static REGISTER: Once = Once::new();
        let class_name = w!("SchemaYoutubeHost");
        REGISTER.call_once(|| {
            let class = WNDCLASSEXW {
                cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                style: CS_HREDRAW | CS_VREDRAW,
                lpfnWndProc: Some(host_wnd_proc),
                lpszClassName: class_name,
                ..Default::default()
            };
            let _ = RegisterClassExW(&class);
        });
        let width = (rect.right - rect.left).max(1);
        let height = (rect.bottom - rect.top).max(1);
        let host = CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            class_name,
            PCWSTR::null(),
            WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS | WS_VISIBLE,
            rect.left,
            rect.top,
            width,
            height,
            Some(parent),
            None,
            None,
            None,
        )?;
        let _ = SetWindowPos(
            host,
            Some(HWND_TOP),
            rect.left,
            rect.top,
            width,
            height,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        Ok(host)
    }

    fn to_rect(bounds: [f64; 4], scale: f64) -> Result<RECT, String> {
        let [x, y, width, height] = bounds;
        if ![x, y, width, height]
            .into_iter()
            .all(|n| (-32768.0..=32768.0).contains(&n))
            || width < 1.0
            || height < 1.0
        {
            return Err("Invalid YouTube bounds".into());
        }
        let px = |value: f64| (value * scale).round() as i32;
        Ok(RECT {
            left: px(x),
            top: px(y),
            right: px(x + width),
            bottom: px(y + height),
        })
    }

    fn make_layout(
        bounds: [f64; 4],
        content_bounds: Option<[f64; 4]>,
        scale: f64,
    ) -> Result<Layout, String> {
        if bounds[0] < 0.0 || bounds[1] < 0.0 {
            return Err("Invalid YouTube bounds".into());
        }
        let host = to_rect(bounds, scale)?;
        let full_logical = content_bounds.unwrap_or(bounds);
        let full = to_rect(full_logical, scale)?;
        // Keep the WebView2 at full widget dimensions offset inside the clipped host HWND,
        // so scrolling the desktop clips smoothly instead of squeezing the page.
        let content = RECT {
            left: full.left - host.left,
            top: full.top - host.top,
            right: full.right - host.left,
            bottom: full.bottom - host.top,
        };
        Ok(Layout {
            host,
            content,
            zoom: zoom_for_width(full_logical[2]),
        })
    }

    unsafe fn sync_page_theme(view: &ICoreWebView2, dark: bool) {
        let script = format!("{}({dark})", include_str!("youtube-theme.js").trim_end());
        let _ = view.ExecuteScript(
            &HSTRING::from(script),
            &ExecuteScriptCompletedHandler::create(Box::new(|_, _| Ok(()))),
        );
    }

    unsafe fn apply_theme(controller: &ICoreWebView2Controller, view: &ICoreWebView2, dark: bool) {
        if let Ok(ctrl2) = controller.cast::<ICoreWebView2Controller2>() {
            let color = if dark {
                COREWEBVIEW2_COLOR {
                    A: 255,
                    R: 29,
                    G: 31,
                    B: 32,
                }
            } else {
                COREWEBVIEW2_COLOR {
                    A: 255,
                    R: 245,
                    G: 243,
                    B: 239,
                }
            };
            let _ = ctrl2.SetDefaultBackgroundColor(color);
        }
        if let Ok(v13) = view.cast::<ICoreWebView2_13>() {
            if let Ok(profile) = v13.Profile() {
                let scheme = if dark {
                    COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK
                } else {
                    COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT
                };
                let _ = profile.SetPreferredColorScheme(scheme);
            }
        }
    }

    unsafe fn apply_layout(
        host: HWND,
        controller: &ICoreWebView2Controller,
        layout: Layout,
    ) -> windows::core::Result<()> {
        let width = (layout.host.right - layout.host.left).max(1);
        let height = (layout.host.bottom - layout.host.top).max(1);
        let _ = SetWindowPos(
            host,
            Some(HWND_TOP),
            layout.host.left,
            layout.host.top,
            width,
            height,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        let _ = controller.SetZoomFactor(layout.zoom);
        let res = controller
            .SetBounds(layout.content)
            .and_then(|()| controller.SetIsVisible(true));
        let _ = controller.NotifyParentWindowPositionChanged();
        res
    }

    pub async fn update(
        window: WebviewWindow,
        bounds: Option<[f64; 4]>,
        content_bounds: Option<[f64; 4]>,
        action: Option<String>,
        query: Option<String>,
        theme: Option<String>,
        pause_media: bool,
    ) -> Result<(), String> {
        let layout = if let Some(bounds) = bounds {
            let scale = window.scale_factor().map_err(|e| e.to_string())?;
            Some(make_layout(bounds, content_bounds, scale)?)
        } else {
            None
        };
        let dark = theme.as_deref().map(|t| t != "light");
        let (send, receive) = oneshot::channel();
        let parent_window = window.clone();
        window
            .with_webview(move |platform| {
                if action.as_deref() == Some("close") {
                    let _ = send.send(unsafe { close_native_view() }.map_err(|error| error.to_string()));
                    return;
                }
                let existing = VIEW.with_borrow(Clone::clone);
                if let (None, Some(layout), None, None) = (&existing, layout, &action, &query) {
                    if PENDING_HOST.with(|pending| pending.get().is_some()) {
                        let _ = send.send(Ok(()));
                        return;
                    }
                    let Ok(parent_hwnd) = parent_window.hwnd() else {
                        let _ = send.send(Err("Main window handle unavailable".into()));
                        return;
                    };
                    unsafe {
                        // Ensure the main wry webview clips sibling child windows above it.
                        let mut main_child = HWND::default();
                        if platform.controller().ParentWindow(&mut main_child).is_ok()
                            && !main_child.is_invalid()
                            && main_child != parent_hwnd
                        {
                            let style = GetWindowLongW(main_child, GWL_STYLE);
                            if (style & WS_CLIPSIBLINGS.0 as i32) == 0 {
                                let _ = SetWindowLongW(
                                    main_child,
                                    GWL_STYLE,
                                    style | WS_CLIPSIBLINGS.0 as i32,
                                );
                            }
                        }
                    }
                    let host = match unsafe { create_host(parent_hwnd, layout.host) } {
                        Ok(host) => host,
                        Err(error) => {
                            let _ = send.send(Err(error.to_string()));
                            return;
                        }
                    };
                    PENDING_HOST.with(|pending| pending.set(Some(host)));
                    let initial_dark = dark.unwrap_or(true);
                    let reply = Rc::new(RefCell::new(Some(send)));
                    let reply_cb = Rc::clone(&reply);
                    // Keep the native child out of Tauri's webview registry so main remains a WebviewWindow.
                    let handler = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(
                        move |status, controller| {
                            let current = PENDING_HOST.with(|pending| {
                                if pending.get() != Some(host) {
                                    return false;
                                }
                                pending.set(None);
                                true
                            });
                            if !current {
                                if let Some(controller) = controller {
                                    let _ = unsafe { controller.Close() };
                                }
                                let _ = unsafe { DestroyWindow(host) };
                                if let Some(tx) = reply_cb.borrow_mut().take() {
                                    let _ = tx.send(Ok(()));
                                }
                                return Ok(());
                            }
                            let result = status.map_err(|e| e.to_string()).and_then(|()| {
                                let controller =
                                    controller.ok_or("WebView2 controller unavailable")?;
                                if let Err(error) =
                                    unsafe { initialize(&controller, host, layout, initial_dark) }
                                {
                                    let _ = unsafe { controller.Close() };
                                    return Err(error.to_string());
                                }
                                VIEW.with_borrow_mut(|view| {
                                    *view = Some(HostedView {
                                        parent: parent_hwnd,
                                        host,
                                        controller,
                                        layout,
                                        fullscreen: false,
                                        dark: initial_dark,
                                    });
                                });
                                Ok(())
                            });
                            if result.is_err() {
                                let _ = unsafe { DestroyWindow(host) };
                            }
                            if let Some(tx) = reply_cb.borrow_mut().take() {
                                let _ = tx.send(result);
                            }
                            Ok(())
                        },
                    ));
                    if let Err(error) = unsafe {
                        platform
                            .environment()
                            .CreateCoreWebView2Controller(host, &handler)
                    } {
                        PENDING_HOST.with(|pending| pending.set(None));
                        let _ = unsafe { DestroyWindow(host) };
                        if let Some(tx) = reply.borrow_mut().take() {
                            let _ = tx.send(Err(error.to_string()));
                        }
                    }
                } else {
                    let _ = send.send(unsafe {
                        apply(
                            existing,
                            layout,
                            action.as_deref(),
                            query.as_deref(),
                            dark,
                            pause_media,
                        )
                    });
                }
            })
            .map_err(|e| e.to_string())?;
        receive
            .await
            .map_err(|_| "Could not initialize WebView2".to_string())?
    }

    unsafe fn initialize(
        controller: &ICoreWebView2Controller,
        host: HWND,
        layout: Layout,
        dark: bool,
    ) -> windows::core::Result<()> {
        let view = controller.CoreWebView2()?;
        if let Ok(v19) = view.cast::<ICoreWebView2_19>() {
            let _ = v19.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW);
        }
        let settings = view.Settings()?;
        settings.SetAreHostObjectsAllowed(false)?;
        settings.SetIsWebMessageEnabled(false)?;
        settings.SetAreDevToolsEnabled(false)?;
        settings.SetIsStatusBarEnabled(false)?;
        apply_theme(controller, &view, dark);
        view.cast::<ICoreWebView2_2>()?.add_DOMContentLoaded(
            &DOMContentLoadedEventHandler::create(Box::new(move |view, _| {
                if let Some(view) = view {
                    let current = VIEW.with_borrow(|slot| slot.as_ref().map_or(dark, |v| v.dark));
                    sync_page_theme(&view, current);
                }
                Ok(())
            })),
            &mut 0,
        )?;
        view.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    let mut uri = PWSTR::null();
                    args.Uri(&mut uri)?;
                    if !url::Url::parse(&take_pwstr(uri)).is_ok_and(|url| permitted(&url)) {
                        args.SetCancel(true)?;
                    }
                }
                Ok(())
            })),
            &mut 0,
        )?;
        view.add_NewWindowRequested(
            &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetHandled(true)?;
                }
                Ok(())
            })),
            &mut 0,
        )?;
        view.add_ContainsFullScreenElementChanged(
            &ContainsFullScreenElementChangedEventHandler::create(Box::new(|sender, _| {
                let Some(view) = sender else {
                    return Ok(());
                };
                let mut is_fs = BOOL(0);
                if view.ContainsFullScreenElement(&mut is_fs).is_err() {
                    return Ok(());
                }
                let fs = is_fs.as_bool();
                VIEW.with_borrow_mut(|slot| {
                    let Some(entry) = slot.as_mut() else {
                        return;
                    };
                    entry.fullscreen = fs;
                    if fs {
                        let mut client = RECT::default();
                        if GetClientRect(entry.parent, &mut client).is_ok() {
                            let fs_layout = Layout {
                                host: client,
                                content: RECT {
                                    left: 0,
                                    top: 0,
                                    right: (client.right - client.left).max(1),
                                    bottom: (client.bottom - client.top).max(1),
                                },
                                zoom: 1.0,
                            };
                            let _ = apply_layout(entry.host, &entry.controller, fs_layout);
                        }
                    } else {
                        let _ = apply_layout(entry.host, &entry.controller, entry.layout);
                    }
                });
                Ok(())
            })),
            &mut 0,
        )?;
        apply_layout(host, controller, layout)?;
        view.Navigate(w!("https://www.youtube.com/"))
    }

    unsafe fn apply(
        existing: Option<HostedView>,
        layout: Option<Layout>,
        action: Option<&str>,
        query: Option<&str>,
        dark: Option<bool>,
        pause_media: bool,
    ) -> Result<(), String> {
        let Some(entry) = existing else {
            return if action == Some("external") {
                crate::open_url_in_browser(HOME)
            } else {
                Ok(())
            };
        };
        let controller = &entry.controller;
        let view = controller.CoreWebView2().map_err(|e| e.to_string())?;
        if let Some(is_dark) = dark {
            if is_dark != entry.dark {
                apply_theme(controller, &view, is_dark);
                sync_page_theme(&view, is_dark);
                VIEW.with_borrow_mut(|slot| {
                    if let Some(v) = slot.as_mut() {
                        v.dark = is_dark;
                    }
                });
            }
        }
        if let Some(raw_query) = query {
            if let Some(target) = resolve_query_url(raw_query) {
                let target_w = HSTRING::from(target);
                return view.Navigate(&target_w).map_err(|e| e.to_string());
            }
            return Ok(());
        }
        let result = match (action, layout) {
            (Some("external"), _) => {
                let mut source = PWSTR::null();
                let url = view
                    .Source(&mut source)
                    .ok()
                    .and_then(|()| url::Url::parse(&take_pwstr(source)).ok())
                    .filter(permitted);
                return crate::open_url_in_browser(url.as_ref().map_or(HOME, url::Url::as_str));
            }
            (Some("back"), _) => view.GoBack(),
            (Some("forward"), _) => view.GoForward(),
            (Some("home"), _) => view.Navigate(w!("https://www.youtube.com/")),
            (Some("reload"), _) => view.Reload(),
            (None, Some(layout)) => {
                VIEW.with_borrow_mut(|slot| {
                    if let Some(v) = slot.as_mut() {
                        v.layout = layout;
                    }
                });
                if entry.fullscreen {
                    Ok(())
                } else {
                    if let Ok(media) = view.cast::<ICoreWebView2_8>() {
                        let _ = media.SetIsMuted(false);
                    }
                    apply_layout(entry.host, controller, layout)
                }
            }
            (None, None) => {
                if pause_media {
                    if let Ok(media) = view.cast::<ICoreWebView2_8>() {
                        let _ = media.SetIsMuted(true);
                    }
                    let _ = view.ExecuteScript(
                        w!("document.querySelectorAll('video,audio').forEach(el=>el.pause())"),
                        &ExecuteScriptCompletedHandler::create(Box::new(|_, _| Ok(()))),
                    );
                }
                let res = controller.SetIsVisible(false);
                let _ = ShowWindow(entry.host, SW_HIDE);
                res
            }
            _ => Ok(()),
        };
        result.map_err(|e| e.to_string())
    }

    unsafe fn close_native_view() -> windows::core::Result<()> {
        PENDING_HOST.with(|pending| pending.set(None));
        if let Some(entry) = VIEW.with_borrow_mut(Option::take) {
            let result = entry.controller.Close();
            let _ = DestroyWindow(entry.host);
            crate::background::trim_launcher_memory();
            return result;
        }
        Ok(())
    }

    pub fn close_for_window(window: &WebviewWindow) {
        let _ = window.with_webview(|_| unsafe { let _ = close_native_view(); });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restricts_top_level_navigation() {
        assert!(permitted(
            &url::Url::parse("https://www.youtube.com/watch?v=example").unwrap()
        ));
        assert!(permitted(
            &url::Url::parse("https://consent.google.com/m").unwrap()
        ));
        assert!(permitted(
            &url::Url::parse("https://youtu.be/dQw4w9WgXcQ").unwrap()
        ));
        assert!(permitted(
            &url::Url::parse("https://music.youtube.com/").unwrap()
        ));
        for url in [
            "https://www.youtube.com.example.org/",
            "http://www.youtube.com/",
            "http://tauri.localhost/",
            "https://accounts.google.com/",
        ] {
            assert!(!permitted(&url::Url::parse(url).unwrap()));
        }
        assert_eq!(
            resolve_query_url("https://youtu.be/abc123").as_deref(),
            Some("https://youtu.be/abc123")
        );
        assert_eq!(
            resolve_query_url("youtu.be/abc123").as_deref(),
            Some("https://youtu.be/abc123")
        );
        assert_eq!(
            resolve_query_url("sodium fabric").as_deref(),
            Some("https://www.youtube.com/results?search_query=sodium+fabric")
        );
        assert!(resolve_query_url("   ").is_none());
        assert!(zoom_for_width(560.0) < 0.8);
        assert_eq!(zoom_for_width(900.0), 1.0);
    }

    #[cfg(windows)]
    #[test]
    fn creates_and_destroys_host_window() {
        use windows::Win32::{
            Foundation::RECT,
            UI::WindowsAndMessaging::{DestroyWindow, GetDesktopWindow},
        };
        unsafe {
            let parent = GetDesktopWindow();
            let host = native::create_host(
                parent,
                RECT {
                    left: 0,
                    top: 0,
                    right: 200,
                    bottom: 200,
                },
            )
            .expect("host child HWND should be created");
            assert!(!host.is_invalid());
            DestroyWindow(host).expect("host child HWND should be destroyed");
        }
    }
}
