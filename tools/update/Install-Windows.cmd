@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0.."
if /i not "%~dp0"=="%CD%\Update847\" goto wrong
if not exist "Update847\app\game\asset_server.py" goto wrong
if not exist "Update847\linux\gmsv" goto wrong
if not exist "opensa-linux.tar.gz" goto wrong
if not exist "base.tar.xz" goto wrong
call Stop-Windows.cmd
if errorlevel 1 exit /b 1
set "oldUpdate="
for %%V in (804 805 806 807 808 809 810 811 812 813 814 815 816 817 818 819 820 821 822 823 824 825 826 827 828 829 830 831 832 833 834 835 836 837 838 839 840 841 842 843 844 845 846) do if exist "Update%%V\单机数值.cf" set "oldUpdate=Update%%V"
if defined oldUpdate (
  powershell -NoProfile -NonInteractive -Command "$p='Update847\单机数值.cf'; $old=[IO.File]::ReadAllText('%oldUpdate%\单机数值.cf'); $new=[IO.File]::ReadAllText($p); foreach($m in [regex]::Matches($old,'(?m)^SP_[A-Z0-9]+=-?[0-9]+')) { $key=$m.Value.Split('=')[0]; if($m.Value -eq 'SP_EXPRATE=2000'){ continue }; if($key -ne 'SP_BATTLEGOLD' -or '%oldUpdate%' -in @('Update816','Update817','Update818','Update819','Update820','Update821','Update822','Update823','Update824','Update825','Update826','Update827','Update828','Update829','Update830','Update831','Update832','Update833','Update834','Update835','Update836','Update839','Update844','Update846')){ $new=$new -replace ('(?m)^'+$key+'=-?[0-9]+'),$m.Value } }; [IO.File]::WriteAllText($p,$new)"
  if errorlevel 1 goto wrong
)
copy /y "Update847\Start-Windows.cmd" "Start-Windows.cmd" >nul
if errorlevel 1 goto wrong
if exist "HD-Windows.cmd" if not exist "HD-Windows.cmd.disabled" ren "HD-Windows.cmd" "HD-Windows.cmd.disabled"
call Start-Windows.cmd
exit /b %errorlevel%
:wrong
echo 请把整个 Update847 文件夹放在原版游戏的 Start-Windows.cmd 旁边，保留文件夹名称，然后重试。
pause
exit /b 1
