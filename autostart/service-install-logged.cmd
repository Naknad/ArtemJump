@echo off
rem Обёртка для запуска с повышением: лог пишется внутри повышенного процесса.
call "%~dp0service-install.cmd" > "%~dp0..\data\install-log.txt" 2>&1
