#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(windows)]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--renderer-process-limit=1 --disable-features=Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion --js-flags=--max-old-space-size=128 --disable-background-networking --disable-component-update",
        );
    }

    schema_launcher_lib::run()
}
