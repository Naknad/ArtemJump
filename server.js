'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;

const FILES = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/style.css': { file: 'style.css', type: 'text/css; charset=utf-8' },
  '/game.js': { file: 'game.js', type: 'text/javascript; charset=utf-8' },
  '/Artem.png': { file: 'Artem.png', type: 'image/png' },
};

function normalizeAddress(addr) {
  if (!addr) return '';
  let a = addr.toLowerCase();
  if (a.startsWith('::ffff:')) a = a.slice(7);
  return a;
}

// Пускаем только loopback, приватные сети (RFC 1918), link-local и IPv6 ULA.
function isLocalAddress(addr) {
  const a = normalizeAddress(addr);
  if (!a) return false;
  if (a === '::1') return true;
  if (/^fe[89ab]/.test(a)) return true; // fe80::/10
  if (/^f[cd]/.test(a)) return true; // fc00::/7
  const m = a.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (octets.some((o) => o > 255)) return false;
  const [o1, o2] = octets;
  if (o1 === 127 || o1 === 10) return true;
  if (o1 === 172 && o2 >= 16 && o2 <= 31) return true;
  if (o1 === 192 && o2 === 168) return true;
  if (o1 === 169 && o2 === 254) return true;
  return false;
}

function lanAddresses() {
  const result = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && isLocalAddress(iface.address)) {
        result.push(iface.address);
      }
    }
  }
  return result;
}

function createServer() {
  return http.createServer((req, res) => {
    if (!isLocalAddress(req.socket.remoteAddress)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('403 Forbidden: only local network clients are allowed');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const pathname = (req.url || '/').split('?')[0];
    const entry = FILES[pathname];
    if (!entry) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    fs.readFile(path.join(__dirname, entry.file), (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('500 Internal Server Error');
        return;
      }
      res.writeHead(200, {
        'Content-Type': entry.type,
        'Content-Length': data.length,
        'Cache-Control': entry.file === 'Artem.png' ? 'public, max-age=3600' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, () => {
    console.log('ArtemJump запущен (доступен только из локальной сети):');
    console.log(`  http://localhost:${PORT}`);
    for (const addr of lanAddresses()) {
      console.log(`  http://${addr}:${PORT}  <- для устройств в локальной сети`);
    }
  });
}

module.exports = { isLocalAddress, createServer };