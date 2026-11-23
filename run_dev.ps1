# Start the web dev environment: backend (port 5679) + frontend (port 3013).
# Web-only: no Electron / desktop build.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting backend (backend-node, port 5679)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\backend-node'; npm run dev" -WindowStyle Normal

Write-Host "Starting frontend (frontweb, port 3013)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\frontweb'; npm run dev" -WindowStyle Normal

Write-Host "Dev servers started!" -ForegroundColor Green
Write-Host "  Backend:  http://localhost:5679" -ForegroundColor Yellow
Write-Host "  Frontend: http://localhost:3013" -ForegroundColor Yellow
