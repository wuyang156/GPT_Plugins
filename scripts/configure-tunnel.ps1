param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$')]
    [string]$TunnelId,
    [string]$TunnelClient = 'tunnel-client'
)
$ErrorActionPreference = 'Stop'
$bridgeRoot = Split-Path -Parent $PSScriptRoot
$bridgeNode = (Get-Command node -ErrorAction Stop).Source
$bridgeAdapter = Join-Path $bridgeRoot 'src\stdio.js'
$bridgeCommand = '"{0}" "{1}"' -f $bridgeNode, $bridgeAdapter
& $TunnelClient init --sample sample_mcp_stdio_local --profile chatgpt-local-bridge --tunnel-id $TunnelId --mcp-command $bridgeCommand
if ($LASTEXITCODE -ne 0) { throw 'Tunnel initialization failed. Check tunnel-client help quickstart.' }
Write-Host 'Profile created. Run scripts\run-tunnel.ps1 to enter the runtime key locally and start the tunnel.'
