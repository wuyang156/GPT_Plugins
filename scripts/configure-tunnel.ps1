param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$')]
    [string]$TunnelId,
    [string]$TunnelClient = 'tunnel-client'
)
$ErrorActionPreference = 'Stop'
$bridgeRoot = Split-Path -Parent $PSScriptRoot
$bridgeLocalClient = Join-Path $bridgeRoot '.local\tools\tunnel-client-v0.0.22\tunnel-client.exe'
if ($TunnelClient -eq 'tunnel-client' -and (Test-Path -LiteralPath $bridgeLocalClient)) { $TunnelClient = $bridgeLocalClient }
$bridgeNode = (Get-Command node -ErrorAction Stop).Source
$bridgeConfigure = Join-Path $PSScriptRoot 'configure-tunnel.mjs'
& $bridgeNode $bridgeConfigure $TunnelClient $TunnelId
if ($LASTEXITCODE -ne 0) { throw 'Tunnel initialization failed. Check tunnel-client help quickstart.' }
Write-Host 'Profile created. Run scripts\run-tunnel.ps1 to enter the runtime key locally and start the tunnel.'
