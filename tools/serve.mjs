// Minimal static file server (used by render.mjs and QC tools)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const MIME = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json',
  '.png':'image/png', '.jpg':'image/jpeg', '.hdr':'application/octet-stream', '.glb':'model/gltf-binary',
  '.ttf':'font/ttf', '.ogg':'audio/ogg', '.wav':'audio/wav', '.css':'text/css', '.md':'text/plain' };
export function serve(root, port = 0) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/no-reflection.html';
      const f = path.join(root, p);
      if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
      fs.readFile(f, (err, data) => {
        if (err) { res.writeHead(404); return res.end('nf'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        res.end(data);
      });
    });
    srv.listen(port, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}
if (process.argv[1] && process.argv[1].endsWith('serve.mjs')) {
  const port = +(process.argv[2] || 8080);
  serve(path.resolve('.'), port).then(({ port }) => console.log('serving on', port));
}
