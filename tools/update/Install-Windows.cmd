@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0.."
if not exist "Update807\linux\gmsv" goto wrong
if not exist "opensa-linux.tar.gz" goto wrong
if not exist "base.tar.xz" goto wrong
call Stop-Windows.cmd
if errorlevel 1 exit /b 1
copy /y "Update807\Start-Windows.cmd" "Start-Windows.cmd" >nul
if errorlevel 1 goto wrong
call Start-Windows.cmd
exit /b %errorlevel%
:wrong
echo 请把整个 Update807 文件夹放在原版游戏的 Start-Windows.cmd 旁边，保留文件夹名称，然后重试。
pause
exit /b 1
