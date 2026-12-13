param(
    [ValidateRange(1, 65535)][int]$Port = 5173,
    [ValidateRange(1, 65535)][int]$BackendPort = 8000
)

$ErrorActionPreference = 'Stop'
$frontend = Join-Path (Split-Path $PSScriptRoot -Parent) 'frontend'
if (-not (Test-Path -LiteralPath (Join-Path $frontend 'node_modules\.bin\vite.cmd') -PathType Leaf)) {
    throw 'Run npm.cmd --prefix frontend ci before starting the console.'
}
$oldTarget = $env:ORBITGUARD_API_TARGET
$env:ORBITGUARD_API_TARGET = "http://127.0.0.1:$BackendPort"
Push-Location -LiteralPath $frontend
try {
    try {
        $health = Invoke-RestMethod "$env:ORBITGUARD_API_TARGET/health" -TimeoutSec 3
        Write-Host "Backend status: $($health.status). Horizons: $($health.available_horizons -join ', ')"
    } catch {
        Write-Warning "Backend health is unavailable at $env:ORBITGUARD_API_TARGET/health."
    }
    Write-Host "OrbitGuard console http://127.0.0.1:$Port"
    & npm.cmd run dev -- --host 127.0.0.1 --port $Port --strictPort
    if ($LASTEXITCODE -ne 0) { throw "Vite exited with code $LASTEXITCODE. Check its output and the selected port." }
} finally {
    Pop-Location
    $env:ORBITGUARD_API_TARGET = $oldTarget
}
