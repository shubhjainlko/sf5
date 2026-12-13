param([ValidateRange(1, 65535)][int]$Port = 8000)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw 'Install the project virtual environment from requirements.lock.txt first.'
}
Push-Location -LiteralPath $root
try {
    Write-Host "OrbitGuard API http://127.0.0.1:$Port  Health http://127.0.0.1:$Port/health"
    if (Test-Path -LiteralPath '.env' -PathType Leaf) {
        & $python -m uvicorn app.main:app --host 127.0.0.1 --port $Port --env-file .env
    } else {
        & $python -m uvicorn app.main:app --host 127.0.0.1 --port $Port
    }
    if ($LASTEXITCODE -ne 0) { throw "Uvicorn exited with code $LASTEXITCODE." }
} finally {
    Pop-Location
}
