const http = require('http');
const fs = require('fs');
const path = require('path');
const { lookupFromInput } = require('./lib/mapcodeLookup');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (reqUrl.pathname === '/api/lookup' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const json = JSON.parse(body || '{}');
        const result = await lookupFromInput(json.input || '');
        sendJson(res, 200, { ok: true, data: result });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || '查詢失敗' });
      }
    });
    return;
  }

  if (reqUrl.pathname === '/api/lookup' && req.method === 'GET') {
    try {
      const input = reqUrl.searchParams.get('input') || '';
      const result = await lookupFromInput(input);
      sendJson(res, 200, { ok: true, data: result });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message || '查詢失敗' });
    }
    return;
  }

  const safePath = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
  const filePath = path.join(PUBLIC_DIR, path.normalize(safePath).replace(/^(\.\.[/\\])+/, ''));

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Japan MapCode Web running at http://localhost:${PORT}`);
});
