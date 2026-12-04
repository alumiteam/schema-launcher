[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$diagnosticClientId = $env:SCHEMA_MICROSOFT_CLIENT_ID
if ([string]::IsNullOrEmpty($diagnosticClientId)) {
    $configurationSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../src-tauri/src/credentials.rs') -Raw
    $clientMatch = [regex]::Match($configurationSource, '(?m)^\s*const\s+BUILTIN_MICROSOFT_CLIENT_ID\s*:\s*&str\s*=\s*"(?<value>[^"\r\n]*)"')
    $diagnosticClientId = $clientMatch.Groups['value'].Value
}
$diagnosticClientId = $diagnosticClientId.Trim()
if ($diagnosticClientId -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') {
    throw 'Microsoft Application (client) ID is missing or invalid.'
}

# Only checks the public app registration. Never signs in, polls for tokens,
# writes credentials, or prints the client ID or the device/user codes.
$diagnosticHttp = [Net.Http.HttpClient]::new()
$diagnosticHttp.Timeout = [TimeSpan]::FromSeconds(25)
try {
    $diagnosticValues = [Collections.Generic.Dictionary[string,string]]::new()
    $diagnosticValues.Add('client_id', $diagnosticClientId)
    $diagnosticValues.Add('scope', 'XboxLive.signin XboxLive.offline_access')
    $diagnosticForm = [Net.Http.FormUrlEncodedContent]::new($diagnosticValues)
    $diagnosticResponse = $diagnosticHttp.PostAsync('https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode', $diagnosticForm).GetAwaiter().GetResult()
    $diagnosticJson = $diagnosticResponse.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
    [PSCustomObject]@{
        HttpStatus = [int]$diagnosticResponse.StatusCode
        DeviceChallengeReceived = -not [string]::IsNullOrEmpty([string]$diagnosticJson.device_code)
        OAuthError = $diagnosticJson.error
        MicrosoftErrorCodes = $diagnosticJson.error_codes
    }
}
finally {
    $diagnosticHttp.Dispose()
}
