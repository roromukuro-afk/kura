@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
call npm run db
start "" /b cmd /c "timeout /t 6 >nul & start http://127.0.0.1:8799/"
call npm run dev
