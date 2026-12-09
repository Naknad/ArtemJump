@echo off
setlocal
rem ArtemJump: служба Windows через NSSM (старт при загрузке ПК, без окон)
rem + иконка-пульт в трее при входе в систему. Часть со службой требует UAC.
set "ROOT=%~dp0.."
for %%I in ("%ROOT%") do set "ROOT=%%~fI"
if not exist "%ROOT%\data" mkdir "%ROOT%\data"

net session >nul 2>&1
if errorlevel 1 (
  echo Запрашиваю права администратора - появится окно UAC...
  powershell -NoProfile -Command "Start-Process -FilePath '%~dp0service-install-logged.cmd' -Verb RunAs -Wait"
) else (
  call "%~dp0service-install.cmd" > "%ROOT%\data\install-log.txt" 2>&1
)
if exist "%ROOT%\data\install-log.txt" type "%ROOT%\data\install-log.txt"
sc query ArtemJump >nul 2>&1
if errorlevel 1 (
  echo ERROR: служба не установлена - смотрите лог выше.
  exit /b 1
)

rem Трей запускается без прав администратора: ключ Run + старт сейчас.
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v ArtemJumpTray /t REG_SZ /d "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%ROOT%\autostart\tray.ps1\"" /f
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%ROOT%\autostart\tray.ps1"
echo.
echo Готово: служба ArtemJump стартует при загрузке ПК, иконка-пульт - в трее.
echo Отключить: autostart\uninstall.cmd
