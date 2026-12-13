# Airbnb — AI Trip War Room (Phase 1 Bootstrap Script for Windows PowerShell)
$ErrorActionPreference = "Stop"

Write-Host "=== Airbnb AI Trip War Room: Phase 1 Environment Setup ===" -ForegroundColor Cyan

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "[OK] Created .env from .env.example" -ForegroundColor Green
} else {
    Write-Host "[OK] .env already exists" -ForegroundColor Green
}

if (-not (Test-Path "server\.env")) {
    Copy-Item ".env.example" "server\.env"
    Write-Host "[OK] Created server\.env from .env.example" -ForegroundColor Green
}

Write-Host "[1/3] Installing server dependencies..." -ForegroundColor Yellow
npm install --prefix server

Write-Host "[2/3] Installing client dependencies..." -ForegroundColor Yellow
npm install --prefix client

Write-Host "[3/3] Checking MongoDB & seeding deterministic dataset..." -ForegroundColor Yellow
try {
    npm run seed --prefix server
    Write-Host "[OK] Database seeded successfully with 4 RBAC users, 3 trips, and 144 venues!" -ForegroundColor Green
} catch {
    Write-Host "[WARN] Local MongoDB not reachable yet. Start MongoDB or run 'docker-compose up -d mongo', then run 'npm run seed --prefix server'." -ForegroundColor DarkYellow
}

Write-Host "=== Phase 1 Setup Complete ===" -ForegroundColor Cyan
