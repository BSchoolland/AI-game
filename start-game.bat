@echo off
echo Starting AI Dungeon...

cd /d "%~dp0"

start "" /B bun run dev

:: Wait for the client to be ready
echo Waiting for server to start...
:wait
curl -s -o NUL http://localhost:5173/ 2>NUL
if %errorlevel% neq 0 (
    timeout /t 1 /nobreak >NUL
    goto wait
)

echo Server is ready! Opening browser...
start http://localhost:5173/

echo.
echo Game is running in the background.
echo Close this window to stop the server.
echo.
pause >NUL
taskkill /F /IM bun.exe >NUL 2>&1
