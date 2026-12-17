const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/icons/icon.svg': ['icons/icon.svg', 'image/svg+xml'],
  '/icons/icon-192.png': ['icons/icon-192.png', 'image/png'],
  '/icons/icon-512.png': ['icons/icon-512.png', 'image/png']
};
http.createServer((req, res) => {
  const file = files[new URL(req.url, 'http://127.0.0.1').pathname];
  if (!file) { res.writeHead(404); res.end(); return; }
  fs.readFile(path.join(__dirname, file[0]), (error, content) => {
    if (error) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache' });
    res.end(content);
  });
}).listen(8765, '127.0.0.1', () => console.log('Preview: http://127.0.0.1:8765/'));
