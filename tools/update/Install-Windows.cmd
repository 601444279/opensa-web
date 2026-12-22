@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0.."
if not exist "Update816\linux\gmsv" goto wrong
if not exist "opensa-linux.tar.gz" goto wrong
if not exist "base.tar.xz" goto wrong
call Stop-Windows.cmd
if errorlevel 1 exit /b 1
if exist "Update815\单机数值.cf" (
  powershell -NoProfile -NonInteractive -Command "$p='Update816\单机数值.cf'; $old=[IO.File]::ReadAllText('Update815\单机数值.cf'); $new=[IO.File]::ReadAllText($p); foreach($m in [regex]::Matches($old,'(?m)^SP_[A-Z0-9]+=-?[0-9]+')) { $key=$m.Value.Split('=')[0]; if($key -ne 'SP_BATTLEGOLD'){ $new=$new -replace ('(?m)^'+$key+'=-?[0-9]+'),$m.Value } }; [IO.File]::WriteAllText($p,$new)"
  if errorlevel 1 goto wrong
)
copy /y "Update816\Start-Windows.cmd" "Start-Windows.cmd" >nul
if errorlevel 1 goto wrong
call Start-Windows.cmd
exit /b %errorlevel%
:wrong
echo 请把整个 Update816 文件夹放在原版游戏的 Start-Windows.cmd 旁边，保留文件夹名称，然后重试。
pause
exit /b 1
