import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { attachGame } from './socket.js';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp', '.bin': 'application/octet-stream' };

export function createGameServer(options) {
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/healthz') return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    const file = path === '/' ? '/index.html' : path;
    if (!/^\/(?:index\.html|viewer\.html|assets\/[\w.-]+)$/.test(file) || !types[extname(file)]) {
      return res.writeHead(404).end();
    }
    try {
      const buf = await readFile(new URL('../dist' + file, import.meta.url));
      res.writeHead(200, { 'Content-Type': types[extname(file)], 'Content-Length': buf.length,
        'Cache-Control': file.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(buf);
    } catch { res.writeHead(404).end('Client not built. Run npm run build.'); }
  });
  server.on('upgrade', (req, socket) => { if (req.url !== '/ws') socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); });
  const game = attachGame(server, options);
  return { server, game, close() { game.close(); return new Promise(resolve => server.close(resolve)); } };
}
