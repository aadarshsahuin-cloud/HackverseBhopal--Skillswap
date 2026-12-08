const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const env = require('./config/env');
const { getDb } = require('./db/database');
const { seedDatabase } = require('./db/seed');
const { handleApiRequest } = require('./routes/api');

const PUBLIC_DIR = path.resolve(__dirname, '../public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp'
};

function serveStatic(req, res, urlObj) {
  let reqPath = urlObj.pathname === '/' ? '/index.html' : urlObj.pathname;
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  let fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    fullPath = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(fullPath);

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': content.length
  });
  res.end(content);
}

function createAppServer({ dbPath = env.dbPath, seed = true } = {}) {
  const db = getDb(dbPath);
  if (seed) {
    seedDatabase(db);
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      return handleApiRequest(req, res, db, urlObj);
    }

    return serveStatic(req, res, urlObj);
  });

  return { server, db };
}

if (require.main === module) {
  const os = require('node:os');
  const { server } = createAppServer();
  server.listen(env.port, '0.0.0.0', () => {
    console.log(`SkillSwap full-stack server running:`);
    console.log(`  Local:   http://localhost:${env.port}`);
    const nets = os.networkInterfaces();
    for (const iface of Object.values(nets)) {
      for (const net of iface || []) {
        if (net.family === 'IPv4' && !net.internal) {
          console.log(`  Android/LAN: http://${net.address}:${env.port}`);
        }
      }
    }
    console.log(`External API key loaded from .env: ${env.externalApiKey ? 'YES (configured)' : 'NO'}`);
  });
}

module.exports = { createAppServer };
