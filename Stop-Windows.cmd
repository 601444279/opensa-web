@echo off
setlocal
chcp 65001 >nul
docker info >nul 2>&1
if errorlevel 1 goto error
echo 正在保存进度，请不要关闭 Docker Desktop……
for /f %%C in ('docker ps -q --filter "name=^/opensa-web-80$" --filter "label=opensa.version=8.0.3"') do (
  docker stop -t 60 %%C
  if errorlevel 1 goto error
)
echo 游戏已关闭。
exit /b 0
:error
echo 请检查 Docker Desktop 是否正在运行。
pause
exit /b 1
