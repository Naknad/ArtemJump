@echo off
setlocal
rem Снимает трей и службу ArtemJump (часть со службой требует UAC).
set "ROOT=%~dp0.."
for %%I in ("%ROOT%") do set "ROOT=%%~fI"

powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*tray.ps1*' -and $_.ProcessId -ne $PID } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v ArtemJumpTray /f >nul 2>&1

if not exist "%ROOT%\data" mkdir "%ROOT%\data"
net session >nul 2>&1
if errorlevel 1 (
  echo Запрашиваю права администратора для удаления службы - появится окно UAC...
  powershell -NoProfile -Command "Start-Process -FilePath '%~dp0uninstall-logged.cmd' -Verb RunAs -Wait"
  if exist "%ROOT%\data\uninstall-log.txt" type "%ROOT%\data\uninstall-log.txt"
  exit /b
)
"%ROOT%\autostart\nssm.exe" stop ArtemJump >nul 2>&1
"%ROOT%\autostart\nssm.exe" remove ArtemJump confirm
echo Служба и автозапуск ArtemJump удалены.
