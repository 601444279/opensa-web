@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if not exist "base.tar.xz" goto missing
if not exist "opensa-linux.tar.gz" goto missing
if not exist "Update846\start.sh" goto missing
docker info --format "{{.OSType}}" | findstr /i /r "^linux" >nul
if errorlevel 1 goto desktop
docker ps -q --filter "name=^/opensa-web-80$" --filter "label=opensa.version=8.0.3" | findstr . >nul
if errorlevel 1 goto prepare
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $local=(Get-FileHash -LiteralPath 'Update846\app\game\asset_server.py' -Algorithm SHA256).Hash; $active=docker exec opensa-web-80 sha256sum /play/game/asset_server.py; if($LASTEXITCODE -ne 0 -or !$active){exit 2}; if(($active -split '\s+')[0] -ne $local){exit 3}; exit 0"
if not errorlevel 1 powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $local=(Get-FileHash -LiteralPath 'Update846\app\game\index.html' -Algorithm SHA256).Hash; $active=docker exec opensa-web-80 sha256sum /play/game/index.html; if($LASTEXITCODE -ne 0 -or !$active){exit 2}; if(($active -split '\s+')[0] -ne $local){exit 3}; exit 0"
if not errorlevel 1 goto ready
echo 当前服务与补丁不一致或无法核对。请先让角色安全下线。
choice /C YN /M "是否保存进度并重启服务以应用当前补丁"
if not "%errorlevel%"=="1" exit /b 1
call Stop-Windows.cmd
if errorlevel 1 exit /b 1
:prepare
docker image inspect opensa-local:8.0.3 >nul 2>&1
if not errorlevel 1 goto launch
echo 正在载入游戏环境，请稍候……
docker load -i opensa-linux.tar.gz
if errorlevel 1 goto error
:launch
if not exist "Saves" mkdir Saves
docker run -d --rm --init --platform linux/amd64 --stop-timeout 60 --name opensa-web-80 --label opensa.version=8.0.3 -p 127.0.0.1:5180:5180 -v opensa-data-80:/play -v "%CD%:/bundle:ro" -v "%CD%\Saves:/backup" --entrypoint bash opensa-local:8.0.3 /bundle/Update846/start.sh
if errorlevel 1 goto error
:ready
echo 首次启动需要解压原图并准备地图，请等待浏览器自动打开……
powershell.exe -NoProfile -Command "$url='http://127.0.0.1:5180/'; $w=New-Object System.Net.WebClient; $w.Proxy=$null; for($i=0;$i -lt 600;$i++){try{if($w.DownloadString($url).Contains('OpenSA-Web') -and $w.DownloadString($url+'api/floors.json').Length -gt 1000){exit 0}}catch{}; if($i %% 5 -eq 0 -and !(docker ps -q --filter 'label=opensa.version=8.0.3')){exit 1}; Start-Sleep 2}; exit 1"
if errorlevel 1 goto error
start "" "http://127.0.0.1:5180/"
exit /b 0
:missing
echo 请确认 v8.0.3 完整包与 Update846 文件夹都在游戏目录内。
goto failed
:desktop
echo 请安装并打开 Docker Desktop，使用 Linux 容器，等引擎运行后重新双击。
echo https://docs.docker.com/desktop/setup/install/windows-install/
goto failed
:error
echo 游戏没有启动。请检查 Docker Desktop 是否正常、磁盘空间是否足够、5180 端口是否被占用。
docker logs --tail 20 opensa-web-80
:failed
pause
exit /b 1
