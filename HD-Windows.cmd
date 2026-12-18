@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
echo 正在下载可选高清包，共三份约 5.13 GB。请勿解压。
call :download hd-8.0.3-1.zip dbe1ec47ae0afd7529de0a3aea366d26d0cf4aa3110dfcdfc8476e830155f151 || goto error
call :download hd-8.0.3-2.zip f6518d3f925f44789deacc9fc82d0a798dd20ce1694ada573cd15f2f18a0a6f5 || goto error
call :download hd-8.0.3-3.zip 6dea8c1935ac128978fbb53c22cb5deb028b7e30b2ee89e469c760a5feb0cc35 || goto error
echo 校验完成。请停止游戏再启动，首次安装需要几分钟。
pause
exit /b 0
:download
if exist "%1" goto verify
curl.exe -fL --retry 3 -C - -o "%1.part" "https://github.com/ttjing218/opensa-hd-pack/releases/download/v8.0.3/%1"
if errorlevel 1 exit /b 1
move /y "%1.part" "%1" >nul
:verify
powershell.exe -NoProfile -Command "if((Get-FileHash '%1' -Algorithm SHA256).Hash -ne '%2'){exit 1}"
if errorlevel 1 (
 echo 请重新下载 %1。
 exit /b 1
)
exit /b 0
:error
echo 下载或校验失败。可重试或手动下载三个 ZIP 放在本脚本旁边。
pause
exit /b 1
