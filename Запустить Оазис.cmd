@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

if exist "release\win-unpacked\Oasis.exe" (
  start "" "release\win-unpacked\Oasis.exe"
) else if exist "node_modules\electron\dist\electron.exe" (
  start "" "node_modules\electron\dist\electron.exe" .
) else (
  echo Не найден ни release\win-unpacked\Oasis.exe, ни node_modules\electron\dist\electron.exe.
  echo Выполните npm install и npm run build.
  pause
  exit /b 1
)
