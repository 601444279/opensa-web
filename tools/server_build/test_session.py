"""在独立的本机测试服上运行一条命令，结束后存档关服。"""
import fcntl
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
RUN = ROOT / 'upstream/_run_test'
PORTS = (10101, 19165, 5274, 5275, 5280)


def listening(port):
    with socket.socket() as sock:
        sock.settimeout(0.3)
        return sock.connect_ex(('127.0.0.1', port)) == 0


def main():
    if len(sys.argv) < 2:
        sys.exit('用法：python3 tools/server_build/test_session.py 测试命令 [参数...]')
    if any(p.is_symlink() for p in (RUN, RUN / 'saac', RUN / 'gmsv')):
        sys.exit('测试目录不能链接到其他运行目录')
    lock = (ROOT / 'upstream/_run_test.session').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    if any(map(listening, PORTS)):
        sys.exit('测试端口已占用，未启停任何服务')
    env = dict(os.environ, SA_RUNTIME='native', SA_RUN_DIR=str(RUN),
               SA_GMSV_DIR=str(RUN / 'gmsv'), SA_GAME_PORT='19165', SA_PORT='19165',
               SA_AC_PORT='10101', SA_ASSET_PORT='5274', SA_GATEWAY_PORT='5275',
               SA_WEB_PORT='5280', SA_HOST='127.0.0.1', SA_LAN='')
    server = ['bash', 'tools/server_build/run.sh']
    web = test = None

    # 启动脚本写完进程号后再处理取消，否则可能留下没有记录的服务。
    cancelled = 0

    def interrupt(sig, frame):
        nonlocal cancelled
        cancelled = 128 + sig
        if test and test.poll() is None:
            test.terminate()

    signals = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)
    for sig in signals:
        signal.signal(sig, interrupt)
    try:
        subprocess.run(server, cwd=ROOT, env=env, check=True, start_new_session=True)
        if cancelled:
            return cancelled
        # dev.sh 退出会通知整个进程组，必须与自玩服及测试命令隔离。
        web = subprocess.Popen(['bash', 'game/dev.sh'], cwd=ROOT, env=env, start_new_session=True)
        for _ in range(120):
            if cancelled:
                return cancelled
            if web.poll() is not None:
                sys.exit('测试网页启动失败')
            if all(map(listening, PORTS)):
                break
            time.sleep(0.5)
        else:
            sys.exit('测试服启动超时')
        test = subprocess.Popen(sys.argv[1:], env=env)
        if cancelled:
            return cancelled
        result = test.wait()
        return cancelled or result
    finally:
        for sig in signals:
            signal.signal(sig, signal.SIG_IGN)
        if test and test.poll() is None:
            test.terminate()
        if web and web.poll() is None:
            os.killpg(web.pid, signal.SIGTERM)
        subprocess.run(server + ['stop'], cwd=ROOT, env=env, check=True)
        if web:
            web.wait(timeout=5)


if __name__ == '__main__':
    sys.exit(main())
