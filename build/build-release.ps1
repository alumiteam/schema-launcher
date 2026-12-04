param(
    [switch]$SkipFrontend,
    [switch]$Offline
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir

if (-not (Get-Command gcc -ErrorAction SilentlyContinue)) {
    $Toolchain = @('C:\msys64\ucrt64\bin', 'C:\msys64\mingw64\bin') |
        Where-Object { Test-Path -LiteralPath "$_\gcc.exe" } | Select-Object -First 1
    if ($Toolchain) { $env:PATH = "$Toolchain;" + $env:PATH }
}
if ((gcc -dumpmachine) -ne 'x86_64-w64-mingw32') { throw 'An x64 MinGW-w64 compiler is required.' }
Get-Command windres -ErrorAction Stop | Out-Null

Write-Host "==> Starting Schema Launcher build..." -ForegroundColor Cyan

if (-not $env:SCHEMA_UPDATE_REPOSITORY) { $env:SCHEMA_UPDATE_REPOSITORY = 'alumiteam/schema-launcher' }

if (-not $SkipFrontend) {
    Write-Host "==> Building frontend..." -ForegroundColor Yellow
    $env:VITE_SCHEMA_REPOSITORY = $env:SCHEMA_UPDATE_REPOSITORY
    npm --prefix "$ProjectRoot/frontend" run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
}

Write-Host "==> Building Tauri release binary..." -ForegroundColor Yellow
$Manifest = Join-Path $ProjectRoot 'src-tauri/Cargo.toml'
$TargetDir = if ($env:CARGO_TARGET_DIR) { [IO.Path]::GetFullPath($env:CARGO_TARGET_DIR) } else { Join-Path $env:TEMP 'schema-launcher-release-target' }
$Cargo = @('+1.98.0-x86_64-pc-windows-gnu')
$CargoFlags = @('--locked', '--manifest-path', $Manifest)
if ($Offline) { $CargoFlags += '--offline' }
if (!$env:CARGO_ENCODED_RUSTFLAGS -and !$env:RUSTFLAGS -and $env:USERPROFILE) {
    $remap = ConvertTo-Json -Compress "--remap-path-prefix=$env:USERPROFILE=ander"
    $CargoFlags += @('--config', "build.rustflags=[$remap]")
}
$BuildInfo = cargo @Cargo build --release @CargoFlags --target-dir $TargetDir --message-format json-render-diagnostics |
    ForEach-Object { ConvertFrom-Json -InputObject $_ }
if ($LASTEXITCODE -ne 0) { throw "Cargo build failed" }

$CoreExe = "$TargetDir\release\schema-launcher.exe"
$WebViewBuild = @($BuildInfo | Where-Object {
    $_.reason -eq 'build-script-executed' -and $_.package_id -match '#webview2-com-sys@'
})
if ($WebViewBuild.Count -ne 1) { throw 'Could not identify the WebView2 loader from the locked build.' }
$LoaderDll = Join-Path $WebViewBuild[0].out_dir 'x64/WebView2Loader.dll'
if (-not (Test-Path -LiteralPath $LoaderDll -PathType Leaf)) {
    throw "WebView2Loader.dll not found at $LoaderDll"
}

Write-Host "==> Building standalone bootstrapper..." -ForegroundColor Yellow
$Work = "$TargetDir\bootstrapper"
New-Item -ItemType Directory -Force -Path $Work | Out-Null

Copy-Item "$ProjectRoot/src-tauri/icons/icon.ico" "$Work\icon.ico" -Force
Copy-Item $CoreExe "$Work\payload.exe" -Force
Copy-Item $LoaderDll "$Work\WebView2Loader.dll" -Force
Copy-Item "$ProjectRoot/src-bootstrapper/launcher.c" "$Work\launcher.c" -Force

$Version = (Get-Content -LiteralPath "$ProjectRoot/src-tauri/tauri.conf.json" -Raw | ConvertFrom-Json).version
$DisplayVersion = $Version -replace '^(\d+\.\d+)\.0$', '$1'
$NumericVersion = ((($Version -split '[-+]')[0] -replace '\.', ',') + ',0')
Set-Content -Path "$Work\app.rc" -Value @"
1 ICON "icon.ico"
1 VERSIONINFO
FILEVERSION $NumericVersion
PRODUCTVERSION $NumericVersion
FILEOS 0x40004
FILETYPE 1
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904B0"
    BEGIN
      VALUE "FileDescription", "Schema Launcher"
      VALUE "ProductName", "Schema Launcher"
      VALUE "FileVersion", "$DisplayVersion"
      VALUE "ProductVersion", "$DisplayVersion"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x0409, 1200
  END
END
101 RCDATA "payload.exe"
102 RCDATA "WebView2Loader.dll"
"@

Push-Location $Work
try {
    windres app.rc -O coff -o app.res
    if ($LASTEXITCODE -ne 0) { throw "windres failed" }

    # Embed the resource identities so a cached launch only reads the two small stamps.
    $coreHash = (Get-FileHash -Algorithm SHA256 -LiteralPath payload.exe).Hash.Substring(0, 16)
    $loaderHash = (Get-FileHash -Algorithm SHA256 -LiteralPath WebView2Loader.dll).Hash.Substring(0, 16)
    gcc "-DCORE_HASH=0x${coreHash}ULL" "-DLOADER_HASH=0x${loaderHash}ULL" -O2 -s -mwindows -municode launcher.c app.res -o "Schema Launcher.exe" -luser32
    if ($LASTEXITCODE -ne 0) { throw "gcc failed to compile bootstrapper" }
} finally {
    Pop-Location
}

$StandaloneExe = "$Work\Schema Launcher.exe"
if (-not (Test-Path $StandaloneExe)) {
    throw "Standalone exe was not produced!"
}

Write-Host "==> Packaging build artifacts..." -ForegroundColor Yellow
$ZipPath = "$ProjectRoot/build/Schema-Launcher-v$Version-windows-x64.zip"
Compress-Archive -LiteralPath $StandaloneExe, "$ProjectRoot/LICENSE" -DestinationPath $ZipPath -Force
Copy-Item -LiteralPath $StandaloneExe -Destination "$ProjectRoot/build/Schema Launcher.exe" -Force
$ZipHash = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$ZipPath.sha256" -Encoding ascii -Value "$ZipHash  $(Split-Path -Leaf $ZipPath)"

Write-Host "==> Build complete!" -ForegroundColor Green
Get-Item "$ProjectRoot/build/Schema Launcher.exe", $ZipPath | Select-Object Name, Length, LastWriteTime
