param([string]$TunnelClient = 'tunnel-client')
$ErrorActionPreference = 'Stop'
if (-not $env:CONTROL_PLANE_API_KEY) {
    $bridgeSecureKey = Read-Host 'OpenAI tunnel runtime key (input hidden)' -AsSecureString
    $bridgeKeyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($bridgeSecureKey)
    try { $env:CONTROL_PLANE_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bridgeKeyPointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bridgeKeyPointer) }
}
try {
    & $TunnelClient doctor --profile chatgpt-local-bridge --explain
    if ($LASTEXITCODE -ne 0) { throw 'Tunnel doctor failed. Review the diagnostics before connecting ChatGPT.' }
    & $TunnelClient run --profile chatgpt-local-bridge
    if ($LASTEXITCODE -ne 0) { throw 'Tunnel client exited with an error.' }
} finally {
    Remove-Item Env:CONTROL_PLANE_API_KEY -ErrorAction SilentlyContinue
}
