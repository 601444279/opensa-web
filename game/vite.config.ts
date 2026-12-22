import { profileSync } from './profile-sync.mjs';
import { spawn } from 'node:child_process';
import { Agent } from 'node:http';
import { defineConfig } from 'vite';

// 浏览器只认一个地址：页面、素材、联网都从 5180 进，再由这里转给素材服务和转接层。
// 另开的测试服（SA_WEB_PORT 不是 5180）用自己的依赖缓存：两套的 proxy 端口不同，Vite 认为配置变了，
// 共用一个缓存会互相重建、把对方页面里的 pixi 加载成两份（报 Extension type environment already has a handler）
const port = process.env.SA_WEB_PORT ?? '5180';
export default defineConfig({
  plugins: [{
    name: 'idle-display',
    configureServer(server) {
      if (process.platform !== 'darwin') return;
      server.middlewares.use('/idle-display', (req, res) => {
        // 只有本机游戏页面可保持这台 Mac 的屏幕常亮。
        if (req.method !== 'GET' || req.headers.accept !== 'text/event-stream' ||
            req.headers['sec-fetch-site'] !== 'same-origin' ||
            !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
          res.writeHead(403).end();
          return;
        }
        // 每个挂机页面只持有自己的临时锁，页面或服务退出就释放。
        const lock = spawn('/usr/bin/caffeinate', ['-di', '-w', String(process.pid)], { stdio: 'ignore' });
        let heartbeat: ReturnType<typeof setInterval>;
        res.once('close', () => {
          clearInterval(heartbeat);
          lock.kill();
        });
        lock.once('error', () => res.writeHead(204).end());
        lock.once('spawn', () => {
          if (res.destroyed) { lock.kill(); return; }
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
          const pulse = () => res.write('data: awake\n\n');
          pulse();
          heartbeat = setInterval(pulse, 15000);
        });
        lock.once('exit', () => res.end());
      });
    },
  }, port === '5180' && {
    name: 'role-profile',
    configureServer(server) { server.middlewares.use('/profile-sync', profileSync()); },
  }],
  build: { target: 'es2022' },  // 与 tsconfig 一致，保留启动时加载界面和地图的顶层 await
  cacheDir: port === '5180' ? undefined : `node_modules/.vite-${port}`,
  server: {
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.SA_ASSET_PORT ?? 5174}`,
        agent: new Agent({ keepAlive: true, timeout: 5000 }),
      },
      '/gm': `http://127.0.0.1:${process.env.SA_GATEWAY_PORT ?? 5175}`,
      '/ws': { target: `ws://127.0.0.1:${process.env.SA_GATEWAY_PORT ?? 5175}`, ws: true },
    },
  },
});
