import http from 'node:http';
import {mkdirSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {handleApi, validateOrder} from './api.js';

export {validateOrder};

const root = dirname(fileURLToPath(import.meta.url)), publicDir = resolve(root, 'public');
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'};

/** Même interface que D1, sur un fichier SQLite local ouvert à la première requête. */
export function localDatabase(file) {
  let db;
  const open = () => {
    if (!db) {
      if (file !== ':memory:') mkdirSync(dirname(file), {recursive: true, mode: 0o700});
      db = new DatabaseSync(file);
    }
    return db;
  };
  const statement = (sql, args = []) => {
    // D1 accepte les paramètres numérotés (?1) ; node:sqlite les attend par nom.
    const numbered = /\?\d/.test(sql);
    const values = numbered ? [Object.fromEntries(args.map((v, i) => ['?' + (i + 1), v]))] : args;
    const query = () => open().prepare(sql);
    return {
      bind: (...next) => statement(sql, next),
      execute: () => ({meta: {changes: Number(query().run(...values).changes)}}),
      run: async () => ({meta: {changes: Number(query().run(...values).changes)}}),
      all: async () => ({results: query().all(...values)}),
      first: async () => query().get(...values) ?? null
    };
  };
  return {
    prepare: sql => statement(sql),
    // Synchrone du début à la fin : aucune autre requête ne s'intercale dans la transaction.
    async batch(statements) {
      const handle = open();
      handle.exec('BEGIN');
      try {
        const results = statements.map(s => s.execute());
        handle.exec('COMMIT');
        return results;
      } catch (error) {
        handle.exec('ROLLBACK');
        throw error;
      }
    },
    close() { db?.close(); db = undefined; }
  };
}

async function api(req, res, env) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
  headers.set('CF-Connecting-IP', req.socket.remoteAddress || 'local');
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
  const request = new Request(`http://${req.headers.host || 'localhost'}${req.url}`, {method: req.method, headers, body, duplex: 'half'});
  const response = await handleApi(request, env, {waitUntil() {}});
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

export function createServer() {
  const db = localDatabase(resolve(process.env.DATA_DIR || resolve(root, 'data'), 'benore.sqlite'));
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; media-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (path.startsWith('/api/')) return await api(req, res, {DB: db, ADMIN_TOKEN: process.env.ADMIN_TOKEN, VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY, VAPID_PRIVATE_JWK: process.env.VAPID_PRIVATE_JWK, VAPID_SUBJECT: process.env.VAPID_SUBJECT});
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end(); }
      const page = path === '/admin' || path.startsWith('/admin/') ? 'admin.html' : 'index.html';
      const file = extname(path) ? resolve(publicDir, '.' + path) : resolve(publicDir, page);
      if (!file.startsWith(publicDir + sep)) { res.writeHead(403); return res.end(); }
      try {
        const bytes = await readFile(file), range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
        if (range) {
          const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
          if (start > end) { res.writeHead(416, {'Content-Range': 'bytes */' + bytes.length}); return res.end(); }
          res.writeHead(206, {'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Content-Range': `bytes ${start}-${end}/${bytes.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1});
          return res.end(req.method === 'HEAD' ? undefined : bytes.subarray(start, end + 1));
        }
        res.writeHead(200, {'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600'});
        res.end(req.method === 'HEAD' ? undefined : bytes);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        res.writeHead(404);
        res.end('Introuvable');
      }
    } catch (error) {
      console.error(error.message);
      if (!res.headersSent) { res.writeHead(500, {'Content-Type': 'application/json; charset=utf-8'}); res.end(JSON.stringify({error: 'Erreur serveur.'})); }
      else res.end();
    }
  });
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000), host = process.env.HOST || '127.0.0.1';
  createServer().listen(port, host, () => console.log('BENORE LUXURY: http://' + host + ':' + port));
}
