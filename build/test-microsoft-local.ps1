param(
    [switch]$AutoApprove = $false,
    [switch]$ResetSandbox = $false,
    [string]$ExePath = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir

if ([string]::IsNullOrWhiteSpace($ExePath)) {
    $ExePath = Join-Path $ScriptDir "Schema Launcher.exe"
}
if (-not (Test-Path -LiteralPath $ExePath)) {
    throw "Launcher executable not found: $ExePath. Run build/build-release.ps1 first."
}

$tcp = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$tcp.Start()
$port = $tcp.LocalEndpoint.Port
$tcp.Stop()

$origin = "http://127.0.0.1:$port"
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("$origin/")
$listener.Start()

$skinPath = Join-Path $ProjectRoot "frontend/public/game/mojang/skin/steve.png"
[byte[]]$defaultSkinBytes = if (Test-Path -LiteralPath $skinPath) {
    [System.IO.File]::ReadAllBytes($skinPath)
} else {
    # 1x1 transparent PNG fallback if repository assets are not adjacent to the script.
    [Convert]::FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
}
[byte[]]$capeBytes = [Convert]::FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAWklEQVR4nO3OQQ0AIAzAwI7/o5kRDE56hTSR2gJ678x1PQAAAAAAAADgT0+fAAAAAAAAAOCL6Q8AAAAAAAAAfDH9AQAAAAAAAIAvpj8AAAAAAAAA8MX0BwAAAAAAAP7zAuQ/B0n/0K2XAAAAAElFTkSuQmCC")

$state = @{
    Mode          = if ($AutoApprove) { "approve" } else { "pending" }
    UserCode      = "TEST-5678"
    ExpiresIn     = 300
    Username      = "SchemaTester"
    Uuid          = "0123456789abcdef0123456789abcdef"
    SkinBytes     = $defaultSkinBytes
    SkinVariant   = "CLASSIC"
    SkinVersion   = 1
    ActiveCapeId  = "schema-test-cape"
}

function Send-Response {
    param(
        [System.Net.HttpListenerResponse]$Resp,
        [int]$StatusCode,
        [string]$ContentType,
        [byte[]]$Bytes
    )
    $Resp.StatusCode = $StatusCode
    $Resp.ContentType = $ContentType
    $Resp.ContentLength64 = $Bytes.Length
    $Resp.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Resp.OutputStream.Close()
}

function Send-Json {
    param(
        [System.Net.HttpListenerResponse]$Resp,
        [int]$StatusCode,
        [object]$Payload
    )
    $json = $Payload | ConvertTo-Json -Depth 8 -Compress
    Send-Response -Resp $Resp -StatusCode $StatusCode -ContentType "application/json; charset=utf-8" -Bytes ([System.Text.Encoding]::UTF8.GetBytes($json))
}

function Read-BodyBytes {
    param([System.Net.HttpListenerRequest]$Req)
    $ms = [System.IO.MemoryStream]::new()
    try {
        $Req.InputStream.CopyTo($ms)
        return $ms.ToArray()
    } finally {
        $ms.Dispose()
    }
}

function Parse-QueryString {
    param([string]$Body)
    $map = @{}
    foreach ($pair in ($Body -split "&")) {
        if ([string]::IsNullOrEmpty($pair)) { continue }
        $kv = $pair -split "=", 2
        $k = [System.Uri]::UnescapeDataString(($kv[0] -replace "\+", " "))
        $v = if ($kv.Length -gt 1) { [System.Uri]::UnescapeDataString(($kv[1] -replace "\+", " ")) } else { "" }
        $map[$k] = $v
    }
    return $map
}

function Extract-UploadedSkinPng {
    param([byte[]]$Bytes)
    $sig = [byte[]]@(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
    $iend = [byte[]]@(0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82)
    $start = -1
    for ($i = 0; $i -le $Bytes.Length - $sig.Length; $i++) {
        $match = $true
        for ($j = 0; $j -lt $sig.Length; $j++) {
            if ($Bytes[$i + $j] -ne $sig[$j]) { $match = $false; break }
        }
        if ($match) { $start = $i; break }
    }
    if ($start -lt 0) { return $null }
    $end = -1
    for ($i = $start + $sig.Length; $i -le $Bytes.Length - $iend.Length; $i++) {
        $match = $true
        for ($j = 0; $j -lt $iend.Length; $j++) {
            if ($Bytes[$i + $j] -ne $iend[$j]) { $match = $false; break }
        }
        if ($match) { $end = $i + $iend.Length; break }
    }
    if ($end -le $start) { return $null }
    $out = New-Object byte[] ($end - $start)
    [Array]::Copy($Bytes, $start, $out, 0, $out.Length)
    return $out
}

function Render-LinkHtml {
    param([string]$Message = "")
    $escapedCode = [System.Net.WebUtility]::HtmlEncode($state.UserCode)
    $escapedMode = [System.Net.WebUtility]::HtmlEncode($state.Mode)
    $banner = if ($Message) {
        "<div class='banner'>$([System.Net.WebUtility]::HtmlEncode($Message))</div>"
    } else {
        ""
    }
    return @"
<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Schema Local Microsoft Auth Simulator</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #141213; color: #f4eef0; margin: 0; padding: 32px 16px; display: grid; place-items: center; min-height: 100vh; box-sizing: border-box; }
  .card { max-width: 460px; width: 100%; background: #1f1b1d; border: 1px solid #3a3236; border-radius: 18px; padding: 26px; box-shadow: 0 20px 50px rgba(0,0,0,.45); }
  h1 { margin: 0 0 8px; font-size: 20px; }
  p { margin: 0 0 16px; color: #c7bdc1; font-size: 14px; line-height: 1.5; }
  .code { font-family: ui-monospace, monospace; font-size: 24px; font-weight: 700; letter-spacing: 3px; background: #2b2427; border: 1px solid #4c4045; border-radius: 12px; padding: 14px; text-align: center; margin-bottom: 18px; color: #ffb4a6; }
  .status { font-size: 12px; color: #9c9196; margin-bottom: 14px; }
  .banner { background: #263829; border: 1px solid #4a7852; color: #c8f2cf; padding: 10px 12px; border-radius: 10px; font-size: 13px; margin-bottom: 16px; }
  .actions { display: grid; gap: 10px; }
  button { border: 0; border-radius: 12px; padding: 12px 14px; font-size: 14px; font-weight: 600; cursor: pointer; text-align: left; }
  button.primary { background: #e87a68; color: #1b0b08; text-align: center; }
  button.secondary { background: #2c2629; color: #f4eef0; border: 1px solid #443b40; }
  button:hover { filter: brightness(1.08); }
</style>
</head>
<body>
  <div class="card">
    <h1>Локальная проверка входа Microsoft</h1>
    <p>Локальный мок-сервер на <code>$origin</code> эмулирует Device Code Flow, Xbox Live, XSTS, Minecraft Services, скины и плащи без подключения к внешним ключам.</p>
    <div class="code">$escapedCode</div>
    <div class="status">Текущее состояние: <strong>$escapedMode</strong></div>
    $banner
    <div class="actions">
      <form method="post" action="/link"><input type="hidden" name="action" value="approve" /><button class="primary" type="submit">Подтвердить вход (SchemaTester · Java Edition)</button></form>
      <form method="post" action="/link"><input type="hidden" name="action" value="reject_app" /><button class="secondary" type="submit">Проверить ошибку InvalidAppRegistration (HTTP 403)</button></form>
      <form method="post" action="/link"><input type="hidden" name="action" value="not_owned" /><button class="secondary" type="submit">Проверить аккаунт без Minecraft Java (notOwned)</button></form>
      <form method="post" action="/link"><input type="hidden" name="action" value="xbox_child" /><button class="secondary" type="submit">Проверить ограничение Xbox Child (XErr 2148916238)</button></form>
      <form method="post" action="/link"><input type="hidden" name="action" value="deny" /><button class="secondary" type="submit">Отклонить авторизацию (access_denied)</button></form>
    </div>
  </div>
</body>
</html>
"@
}

$tempRoot = (Resolve-Path -LiteralPath ([System.IO.Path]::GetTempPath())).Path
$sandboxDir = Join-Path $tempRoot 'SchemaLauncher-MicrosoftTest'
if (Test-Path -LiteralPath $sandboxDir) {
    $sandbox = Get-Item -LiteralPath $sandboxDir -Force
    if ($sandbox.FullName -ne $sandboxDir -or !$sandbox.PSIsContainer -or
        ($sandbox.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unexpected Microsoft test directory: $sandboxDir"
    }
    if ($ResetSandbox) { Remove-Item -LiteralPath $sandbox.FullName -Recurse -Force }
}
New-Item -ItemType Directory -Force -Path $sandboxDir | Out-Null
Write-Host "Sandbox config dir: $sandboxDir" -ForegroundColor DarkGray

Write-Host "Mock Microsoft Auth server listening at $origin" -ForegroundColor Cyan
Write-Host "Browser login page: $origin/link (auto-approve: $AutoApprove)" -ForegroundColor Cyan
Write-Host "Starting launcher... Press Ctrl+C here to stop the local test server." -ForegroundColor Green

$coreSeen = $false
try {
    $launchStart = Get-Date
    $startInfo = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $ExePath).Path)
    $startInfo.UseShellExecute = $false
    $startInfo.EnvironmentVariables['SCHEMA_MICROSOFT_TEST_URL'] = $origin
    $startInfo.EnvironmentVariables['SCHEMA_CONFIG_DIR'] = $sandboxDir
    $startInfo.EnvironmentVariables['WEBVIEW2_USER_DATA_FOLDER'] = Join-Path $sandboxDir 'webview'
    [System.Diagnostics.Process]::Start($startInfo).Dispose()
    $pendingContextTask = $listener.GetContextAsync()
    while ($listener.IsListening) {
        if ($pendingContextTask.Wait(400)) {
            $ctx = $pendingContextTask.GetAwaiter().GetResult()
            $pendingContextTask = $listener.GetContextAsync()

            $req = $ctx.Request
            $resp = $ctx.Response
            $path = $req.Url.AbsolutePath

            try {
                if ($req.HttpMethod -eq "POST" -and $path -eq "/devicecode") {
                    $state.Mode = if ($AutoApprove) { "approve" } else { "pending" }
                    $state.UserCode = "LOCL-" + (Get-Random -Minimum 1000 -Maximum 9999)
                    Write-Host "[devicecode] issued code $($state.UserCode)" -ForegroundColor Cyan
                    Send-Json -Resp $resp -StatusCode 200 -Payload @{
                        device_code      = "dev-local-1"
                        user_code        = $state.UserCode
                        verification_uri = "$origin/link"
                        expires_in       = $state.ExpiresIn
                        interval         = 1
                    }
                }
                elseif ($path -eq "/link") {
                    if ($req.HttpMethod -eq "POST") {
                        $body = [System.Text.Encoding]::UTF8.GetString((Read-BodyBytes -Req $req))
                        $form = Parse-QueryString -Body $body
                        $action = [string]$form["action"]
                        if ($action -in @("approve", "reject_app", "not_owned", "xbox_child", "deny")) {
                            $state.Mode = $action
                            Write-Host "[link] simulated outcome set to '$action'" -ForegroundColor Yellow
                        }
                        $html = Render-LinkHtml -Message "Выбран сценарий: $($state.Mode). Можно вернуться в Schema Launcher."
                        Send-Response -Resp $resp -StatusCode 200 -ContentType "text/html; charset=utf-8" -Bytes ([System.Text.Encoding]::UTF8.GetBytes($html))
                    } else {
                        $html = Render-LinkHtml
                        Send-Response -Resp $resp -StatusCode 200 -ContentType "text/html; charset=utf-8" -Bytes ([System.Text.Encoding]::UTF8.GetBytes($html))
                    }
                }
                elseif ($req.HttpMethod -eq "POST" -and $path -eq "/token") {
                    $body = [System.Text.Encoding]::UTF8.GetString((Read-BodyBytes -Req $req))
                    $form = Parse-QueryString -Body $body
                    $grant = [string]$form["grant_type"]
                    if ($grant -eq "refresh_token") {
                        Write-Host "[token] refreshed local Microsoft token" -ForegroundColor Green
                        Send-Json -Resp $resp -StatusCode 200 -Payload @{
                            access_token  = "ms-local-access-refreshed"
                            refresh_token = "ms-local-refresh"
                            expires_in    = 3600
                        }
                    } elseif ($state.Mode -eq "pending") {
                        Send-Json -Resp $resp -StatusCode 400 -Payload @{ error = "authorization_pending" }
                    } elseif ($state.Mode -eq "deny") {
                        Write-Host "[token] returning access_denied" -ForegroundColor Yellow
                        Send-Json -Resp $resp -StatusCode 400 -Payload @{ error = "access_denied" }
                    } else {
                        Write-Host "[token] issued local Microsoft OAuth token (mode=$($state.Mode))" -ForegroundColor Green
                        Send-Json -Resp $resp -StatusCode 200 -Payload @{
                            access_token  = "ms-local-access"
                            refresh_token = "ms-local-refresh"
                            expires_in    = 3600
                        }
                    }
                }
                elseif ($req.HttpMethod -eq "POST" -and $path -eq "/xbox") {
                    Send-Json -Resp $resp -StatusCode 200 -Payload @{
                        Token         = "xbox-local-token"
                        DisplayClaims = @{ xui = @(@{ uhs = "uhs-local-1" }) }
                    }
                }
                elseif ($req.HttpMethod -eq "POST" -and $path -eq "/xsts") {
                    if ($state.Mode -eq "xbox_child") {
                        Write-Host "[xsts] simulating Xbox Child XErr 2148916238" -ForegroundColor Yellow
                        Send-Json -Resp $resp -StatusCode 401 -Payload @{ XErr = 2148916238 }
                    } else {
                        Send-Json -Resp $resp -StatusCode 200 -Payload @{
                            Token         = "xsts-local-token"
                            DisplayClaims = @{ xui = @(@{ uhs = "uhs-local-1"; xid = "2535499999" }) }
                        }
                    }
                }
                elseif ($req.HttpMethod -eq "POST" -and $path -eq "/mc") {
                    if ($state.Mode -eq "reject_app") {
                        Write-Host "[mc] simulating 403 InvalidAppRegistration" -ForegroundColor Yellow
                        Send-Json -Resp $resp -StatusCode 403 -Payload @{
                            error        = "ForbiddenOperationException"
                            errorMessage = "Invalid app registration, see https://aka.ms/appreginfo for more information."
                        }
                    } else {
                        Send-Json -Resp $resp -StatusCode 200 -Payload @{
                            access_token = "mc-local-access"
                            expires_in   = 86400
                        }
                    }
                }
                elseif ($req.HttpMethod -eq "GET" -and $path -eq "/entitlements") {
                    if ($state.Mode -eq "not_owned") {
                        Write-Host "[entitlements] returning empty list (notOwned)" -ForegroundColor Yellow
                        Send-Json -Resp $resp -StatusCode 200 -Payload @{ items = @() }
                    } else {
                        Send-Json -Resp $resp -StatusCode 200 -Payload @{
                            items = @(@{ name = "game_minecraft" }, @{ name = "product_minecraft" })
                        }
                    }
                }
                elseif ($req.HttpMethod -eq "GET" -and $path -eq "/profile") {
                    $capeState = if ($state.ActiveCapeId -eq "schema-test-cape") { "ACTIVE" } else { "INACTIVE" }
                    Send-Json -Resp $resp -StatusCode 200 -Payload @{
                        id    = $state.Uuid
                        name  = $state.Username
                        skins = @(@{
                            id      = "schema-local-skin-$($state.SkinVersion)"
                            state   = "ACTIVE"
                            variant = $state.SkinVariant
                            url     = "$origin/texture/skin.png?v=$($state.SkinVersion)"
                        })
                        capes = @(@{
                            id    = "schema-test-cape"
                            state = $capeState
                            alias = "Schema Test Cape"
                            url   = "$origin/texture/cape.png"
                        })
                    }
                }
                elseif ($req.HttpMethod -eq "POST" -and $path -eq "/profile/skins") {
                    $rawBody = Read-BodyBytes -Req $req
                    $png = Extract-UploadedSkinPng -Bytes $rawBody
                    $text = [System.Text.Encoding]::ASCII.GetString($rawBody)
                    if ($text -match 'name="variant"\r?\n\r?\nslim') {
                        $state.SkinVariant = "SLIM"
                    } else {
                        $state.SkinVariant = "CLASSIC"
                    }
                    if ($null -ne $png -and $png.Length -gt 0) {
                        $state.SkinBytes = $png
                        $state.SkinVersion++
                    }
                    Write-Host "[skins] uploaded local test skin (variant=$($state.SkinVariant), bytes=$($state.SkinBytes.Length))" -ForegroundColor Green
                    Send-Json -Resp $resp -StatusCode 200 -Payload @{ id = $state.Uuid; name = $state.Username }
                }
                elseif ($req.HttpMethod -eq "DELETE" -and $path -eq "/profile/skins/active") {
                    $state.SkinBytes = $defaultSkinBytes
                    $state.SkinVariant = "CLASSIC"
                    $state.SkinVersion++
                    Write-Host "[skins] reset local skin to default" -ForegroundColor Green
                    Send-Response -Resp $resp -StatusCode 200 -ContentType "application/json" -Bytes ([System.Text.Encoding]::UTF8.GetBytes("{}"))
                }
                elseif ($path -eq "/profile/capes/active") {
                    if ($req.HttpMethod -eq "DELETE") {
                        $state.ActiveCapeId = ""
                    } elseif ($req.HttpMethod -eq "PUT") {
                        $state.ActiveCapeId = "schema-test-cape"
                    }
                    Write-Host "[capes] activeCapeId='$($state.ActiveCapeId)'" -ForegroundColor Green
                    Send-Json -Resp $resp -StatusCode 200 -Payload @{ id = $state.Uuid; name = $state.Username }
                }
                elseif ($req.HttpMethod -eq "GET" -and $path -eq "/texture/skin.png") {
                    Send-Response -Resp $resp -StatusCode 200 -ContentType "image/png" -Bytes $state.SkinBytes
                }
                elseif ($req.HttpMethod -eq "GET" -and $path -eq "/texture/cape.png") {
                    Send-Response -Resp $resp -StatusCode 200 -ContentType "image/png" -Bytes $capeBytes
                }
                else {
                    Send-Json -Resp $resp -StatusCode 404 -Payload @{ error = "not_found" }
                }
            } catch {
                try {
                    Send-Json -Resp $resp -StatusCode 500 -Payload @{ error = "mock_error" }
                } catch {}
            }
        } else {
            $procs = @(Get-Process -Name "Schema Launcher Core" -ErrorAction SilentlyContinue | Where-Object { try { $_.StartTime -ge $launchStart.AddSeconds(-3) } catch { $false } })
            if ($procs.Count -gt 0) {
                $coreSeen = $true
            } elseif ($coreSeen) {
                Write-Host "Launcher exited; stopping local mock server." -ForegroundColor DarkGray
                break
            }
        }
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
