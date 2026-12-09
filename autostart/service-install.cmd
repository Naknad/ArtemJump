@echo off
setlocal
rem Часть install.cmd с правами администратора: служба ArtemJump через NSSM.
net session >nul 2>&1
if errorlevel 1 (
  echo ERROR: нет прав администратора.
  exit /b 1
)
set "ROOT=%~dp0.."
for %%I in ("%ROOT%") do set "ROOT=%%~fI"
set "NSSM=%ROOT%\autostart\nssm.exe"
set "NODE="
for /f "delims=" %%I in ('where node 2^>nul') do if not defined NODE set "NODE=%%I"
if not defined NODE (
  echo ERROR: Node.js не найден в PATH.
  exit /b 1
)

echo Глушим старый скрытый сервер на порту 3000...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v ArtemJump /f >nul 2>&1

if not exist "%ROOT%\data" mkdir "%ROOT%\data"
sc query ArtemJump >nul 2>&1
if errorlevel 1 (
  echo Устанавливаю службу ArtemJump...
  "%NSSM%" install ArtemJump "%NODE%" server.js
) else (
  echo Служба уже существует - обновляю параметры.
)
"%NSSM%" set ArtemJump AppDirectory "%ROOT%"
"%NSSM%" set ArtemJump Description "ArtemJump - LAN-only web game server"
"%NSSM%" set ArtemJump AppStdout "%ROOT%\data\server-out.log"
"%NSSM%" set ArtemJump AppStderr "%ROOT%\data\server-err.log"
"%NSSM%" set ArtemJump AppRotateFiles 1
"%NSSM%" set ArtemJump AppRotateBytes 1048576
"%NSSM%" set ArtemJump AppExit Default Restart
"%NSSM%" set ArtemJump AppRestartDelay 2000

rem Разрешаем текущему пользователю рулить службой из трея без повышения прав.
for /f "delims=" %%I in ('powershell -NoProfile -Command "(New-Object System.Security.Principal.NTAccount($env:USERNAME)).Translate([System.Security.Principal.SecurityIdentifier]).Value"') do set "USID=%%I"
sc sdset ArtemJump "D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)(A;;RPWPDTLOLC;;;%USID%)"
echo Запускаю службу...
"%NSSM%" start ArtemJump
echo DONE: служба ArtemJump установлена и запущена.
