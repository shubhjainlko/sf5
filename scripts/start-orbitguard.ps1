param(
    [ValidateRange(1, 65535)][int]$BackendPort = 8000,
    [ValidateRange(1, 65535)][int]$FrontendPort = 5173
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$healthUrl = "http://127.0.0.1:$BackendPort/health"

function Get-OrbitGuardHealth {
    try { Invoke-RestMethod $healthUrl -TimeoutSec 2 } catch { $null }
}

$health = Get-OrbitGuardHealth
if ($health -and $health.status -ne 'ok') {
    throw "The backend on port $BackendPort is degraded. Inspect its startup log or select another port."
}
if (-not $health) {
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if ($listeners.Port -contains $BackendPort) {
        throw "Port $BackendPort is already occupied. Select another port with -BackendPort."
    }
    $logs = Join-Path $root 'registry'
    $stderr = Join-Path $logs "backend-$BackendPort.stderr.log"
    $stdout = Join-Path $logs "backend-$BackendPort.stdout.log"
    $script = Join-Path $PSScriptRoot 'start-backend.ps1'
    $backend = Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -PassThru -WorkingDirectory $root `
        -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -Port $BackendPort" `
        -RedirectStandardError $stderr -RedirectStandardOutput $stdout
    Write-Host "Starting backend (launcher PID $($backend.Id)). Logs: $stderr and $stdout"
    $deadline = [DateTime]::UtcNow.AddMinutes(2)
    do {
        Start-Sleep -Seconds 1
        $health = Get-OrbitGuardHealth
    } until ($health -or $backend.HasExited -or [DateTime]::UtcNow -ge $deadline)
    if (-not $health -or $health.status -ne 'ok') {
        throw "Backend failed readiness. Check $stderr."
    }
}
Write-Host "Backend ready. It stays running when the frontend exits."
& (Join-Path $PSScriptRoot 'start-frontend.ps1') -Port $FrontendPort -BackendPort $BackendPort
