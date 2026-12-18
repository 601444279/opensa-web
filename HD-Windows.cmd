@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "file=hd-pack-v1.0.zip"
if exist "%file%" goto verify
echo 正在下载可选高清图包……
curl.exe -fL --retry 3 -C - -o "%file%.part" "https://github.com/ttjing218/opensa-hd-pack/releases/download/v1.0/%file%"
if errorlevel 1 goto error
move /y "%file%.part" "%file%" >nul
:verify
powershell.exe -NoProfile -Command "if((Get-FileHash 'hd-pack-v1.0.zip' -Algorithm SHA256).Hash -ne '55b6823f7cb83bd37aa303c2a9053d8d6bffc553c5ad494f5b20aedfaaca8ec3'){exit 1}"
if errorlevel 1 goto error
echo 高清包已就绪。请先停止游戏再启动，进入地图后按 H 切换。
pause
exit /b 0
:error
echo 下载或校验失败。请重试，或手动下载正确的 hd-pack-v1.0.zip 放在本文件旁。
pause
exit /b 1
