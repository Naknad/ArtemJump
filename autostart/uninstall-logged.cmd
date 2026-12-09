@echo off
rem Обёртка для запуска с повышением: лог пишется внутри повышенного процесса.
call "%~dp0uninstall.cmd" > "%~dp0..\data\uninstall-log.txt" 2>&1
