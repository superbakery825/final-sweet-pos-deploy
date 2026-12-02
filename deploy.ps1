Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "Sweet POS Production Deployment Script" -ForegroundColor Cyan
Write-Host "===================================================" -ForegroundColor Cyan

Write-Host "`n[1/3] Building frontend production bundle..." -ForegroundColor Yellow
npm --prefix frontend run build
if ($LASTEXITCODE -ne 0) {
    Write-Error "Frontend build failed with code $LASTEXITCODE"
    exit $LASTEXITCODE
}

Write-Host "`n[2/3] Applying database migrations..." -ForegroundColor Yellow
if (Test-Path ".\venv\Scripts\python.exe") {
    .\venv\Scripts\python.exe -m alembic -c backend/alembic.ini upgrade head
} else {
    python -m alembic -c backend/alembic.ini upgrade head
}
if ($LASTEXITCODE -ne 0) {
    Write-Error "Database migration failed with code $LASTEXITCODE"
    exit $LASTEXITCODE
}

Write-Host "`n[3/3] Starting Sweet POS Production Server on http://localhost:8000..." -ForegroundColor Green
if (Test-Path ".\venv\Scripts\uvicorn.exe") {
    .\venv\Scripts\uvicorn.exe backend.main:app --host 127.0.0.1 --port 8000
} else {
    uvicorn backend.main:app --host 127.0.0.1 --port 8000
}
