// Serve the current build (dist/) for the critics, the way Netlify would: static files,
// SPA fallback, and /api/* forwarded to the live site's functions.
//   npm run build && NODE_USE_ENV_PROXY=1 node critics/serve.mjs   → http://localhost:4173
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT || 4173);
const API = process.env.CRITIC_API || 'https://bad-beat-club.netlify.app';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };

http
  .createServer(async (req, res) => {
    try {
      if (req.url.startsWith('/api/')) {
        const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); });
        const r = await fetch(API + req.url, { method: req.method, headers: { 'content-type': req.headers['content-type'] || 'application/json' }, body });
        res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json' });
        res.end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      let file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        const idx = path.join(file, 'index.html');
        file = file.startsWith(ROOT) && fs.existsSync(idx) ? idx : path.join(ROOT, 'index.html');
      }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end(String(e.message));
    }
  })
  .listen(PORT, () => console.log(`critics: http://localhost:${PORT} (api → ${API})`));
