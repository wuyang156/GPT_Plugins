param([string]$TunnelClient = 'tunnel-client', [switch]$Managed)
$ErrorActionPreference = 'Stop'
$bridgeRoot = Split-Path -Parent $PSScriptRoot
$bridgeLocalClient = Join-Path $bridgeRoot '.local\tools\tunnel-client-v0.0.22\tunnel-client.exe'
if ($TunnelClient -eq 'tunnel-client' -and (Test-Path -LiteralPath $bridgeLocalClient)) { $TunnelClient = $bridgeLocalClient }
if ($Managed) {
    try {
        $bridgeExisting = & $TunnelClient runtimes status chat2work --json 2>$null | ConvertFrom-Json
        if ($bridgeExisting.process_running -and $bridgeExisting.ready) {
            Write-Host 'Tunnel chat2work is already running and ready.'
            exit 0
        }
    } catch { # No managed runtime yet. Continue startup.
    }
}
if (-not $env:CONTROL_PLANE_API_KEY) {
    $bridgeKeyFile = Join-Path $bridgeRoot '.local\tunnel-key.dpapi'
    if (Test-Path -LiteralPath $bridgeKeyFile) {
        $bridgeSecureKey = Get-Content -LiteralPath $bridgeKeyFile -Raw | ConvertTo-SecureString
    } else {
        $bridgeSecureKey = Read-Host 'OpenAI tunnel runtime key (input hidden)' -AsSecureString
    }
    $bridgeKeyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($bridgeSecureKey)
    try { $env:CONTROL_PLANE_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bridgeKeyPointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bridgeKeyPointer) }
}
try {
    & $TunnelClient doctor --profile chatgpt-local-bridge --explain
    if ($LASTEXITCODE -ne 0) { throw 'Tunnel doctor failed. Review the diagnostics before connecting ChatGPT.' }
    if ($Managed) {
        $bridgeNode = (Get-Command node -ErrorAction Stop).Source
        & $bridgeNode (Join-Path $PSScriptRoot 'connect-tunnel.mjs') $TunnelClient
    } else {
        & $TunnelClient run --profile chatgpt-local-bridge
    }
    if ($LASTEXITCODE -ne 0) { throw 'Tunnel client exited with an error.' }
} finally {
    Remove-Item Env:CONTROL_PLANE_API_KEY -ErrorAction SilentlyContinue
}
