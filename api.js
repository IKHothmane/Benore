// API commune au Worker Cloudflare (D1) et au serveur Node local (SQLite).
import {products as seed, shippingFee} from './public/products.js';

export const STATUSES = ['pending', 'waiting', 'processing', 'shipped', 'delivered', 'cancelled'];
const BADGES = ['Aucun', 'Nouveaute', 'Solde', 'Rupture'];
const MAX_PHOTOS = 5, MAX_PHOTO_CHARS = 60_000, MAX_PRODUCT_REQUEST = 340_000;
const MAX_STOCK = 10_000, MAX_PRICE = 100_000, MAX_SIZES = 40;
const SEED_STOCK = 10;
const COOKIE = 'benore_admin';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const json = (status, data, headers = {}) => Response.json(data, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers}});
const text = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : null;

async function readBody(request, max = 16_000) {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new HttpError(400, 'Format JSON requis.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'Corps requis.');
  const decoder = new TextDecoder();
  let size = 0, out = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw new HttpError(413, 'Requête trop volumineuse.'); }
    out += decoder.decode(value, {stream: true});
  }
  try {
    const data = JSON.parse(out + decoder.decode());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* traité ci-dessous */ }
  throw new HttpError(400, 'Requête invalide.');
}

/* ---------- Base de données ---------- */

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS products (slug TEXT PRIMARY KEY, data TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, version INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS admin_devices (endpoint TEXT PRIMARY KEY, created_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS client_removals (client_key TEXT PRIMARY KEY, removed_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)'
];

function seedProduct(p, index, now) {
  return {
    slug: p.id, name: p.name, family: p.family, color: p.color, accent: p.accent, description: p.description,
    price: p.price, compareAtPrice: 0, badge: 'Aucun', hidden: false, crop: p.crop, tryOn: true, images: [],
    stockBySize: {Unique: SEED_STOCK}, createdAt: now - index, updatedAt: now
  };
}
export const defaultCatalogue = () => seed.map((p, i) => seedProduct(p, i, Date.now()));

// On ne mémorise qu'une préparation terminée : un Worker ne doit pas attendre les E/S d'une autre requête.
// La préparation peut sans risque s'exécuter deux fois en parallèle.
const ready = new WeakSet();
async function ensureSchema(db) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map(sql => db.prepare(sql)));
  // Le catalogue d'origine n'est inséré qu'une fois : un produit supprimé ne revient pas.
  if (!await db.prepare("SELECT 1 FROM meta WHERE key='seeded'").first()) {
    const now = Date.now();
    await db.batch([
      ...seed.map((p, i) => db.prepare('INSERT OR IGNORE INTO products (slug,data,hidden,created_at,version) VALUES (?,?,0,?,?)').bind(p.id, JSON.stringify(seedProduct(p, i, now)), now - i, now)),
      db.prepare("INSERT OR IGNORE INTO meta (key,value) VALUES ('seeded','1')")
    ]);
  }
  ready.add(db);
}

const loadProducts = async db => (await db.prepare('SELECT data FROM products ORDER BY created_at DESC').all()).results.map(r => JSON.parse(r.data));
const findProduct = async (db, slug) => {
  const row = await db.prepare('SELECT data, version FROM products WHERE slug=?').bind(slug).first();
  return row ? {product: JSON.parse(row.data), version: row.version} : null;
};

/* ---------- Produits ---------- */

const imageUrl = (p, i) => p.images[i]?.startsWith('data:') ? `/api/products/${encodeURIComponent(p.slug)}/image/${i}?v=${p.updatedAt}` : p.images[i];
const stockTotal = p => Object.values(p.stockBySize).reduce((a, b) => a + b, 0);
const isSoldOut = p => p.badge === 'Rupture' || stockTotal(p) < 1;

function publicProduct(p) {
  return {
    id: p.slug, name: p.name, family: p.family, color: p.color, accent: p.accent, description: p.description,
    price: p.price, compareAtPrice: p.compareAtPrice, badge: p.badge, crop: p.crop, tryOn: !!p.tryOn,
    images: p.images.map((_, i) => imageUrl(p, i)), stockBySize: p.stockBySize, soldOut: isSoldOut(p)
  };
}

export function slugify(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function safeImage(src) {
  if (typeof src !== 'string') return false;
  if (src.startsWith('data:')) return src.length <= MAX_PHOTO_CHARS && /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(src);
  if (src.length > 2048) return false;
  if (src.startsWith('/')) return !src.startsWith('//') && !/[\\"'<>\s]/.test(src);
  return false; // La politique de sécurité du site n'autorise que les images locales ou envoyées.
}

function validateProduct(input, existing) {
  const name = text(input.name, 1, 160);
  if (!name) throw new HttpError(400, 'Saisissez le nom du produit (160 caractères maximum).');
  const slug = existing?.slug ?? slugify(name).slice(0, 80);
  if (!slug) throw new HttpError(400, 'Ajoutez une lettre latine ou un chiffre au nom du produit.');
  const price = Number(input.price), compareAtPrice = Number(input.compareAtPrice || 0);
  if (!Number.isFinite(price) || price <= 0 || price > MAX_PRICE) throw new HttpError(400, 'Indiquez un prix de vente supérieur à zéro.');
  if (!Number.isFinite(compareAtPrice) || compareAtPrice < 0 || compareAtPrice > MAX_PRICE) throw new HttpError(400, 'Prix avant solde invalide.');
  const family = text(input.family, 1, 40);
  if (!family) throw new HttpError(400, 'Indiquez la famille de couleur.');
  const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  if (!hex.test(input.color) || !hex.test(input.accent)) throw new HttpError(400, 'Couleurs invalides.');
  const description = text(input.description ?? '', 0, 4000);
  if (description === null) throw new HttpError(400, 'Description trop longue (4000 caractères maximum).');
  if (!BADGES.includes(input.badge)) throw new HttpError(400, 'Statut produit invalide.');
  const stock = input.stockBySize;
  if (!stock || typeof stock !== 'object' || Array.isArray(stock)) throw new HttpError(400, 'Stock invalide.');
  const entries = Object.entries(stock);
  if (entries.length > MAX_SIZES || entries.some(([size, q]) => !/^[\p{L}\p{N} .,/+-]{1,24}$/u.test(size) || size.trim() !== size || ['__proto__', 'constructor', 'prototype'].includes(size.toLowerCase()) || !Number.isSafeInteger(q) || q < 0 || q > MAX_STOCK))
    throw new HttpError(400, 'Tailles ou quantités invalides (40 tailles maximum).');
  const images = input.images;
  if (!Array.isArray(images) || images.length > MAX_PHOTOS || images.some(src => !safeImage(src)))
    throw new HttpError(400, 'Ajoutez 1 à 5 photos valides (45 Ko par photo compressée).');
  if (!images.length && !existing?.crop) throw new HttpError(400, 'Ajoutez au moins une photo.');
  const now = Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1);
  return {
    slug, name, family, color: input.color, accent: input.accent, description, price, compareAtPrice,
    badge: input.badge, hidden: input.hidden === true, crop: existing?.crop, tryOn: existing?.tryOn ?? false,
    images: [...new Set(images)], stockBySize: Object.fromEntries(entries), createdAt: existing?.createdAt ?? now, updatedAt: now
  };
}

async function saveProduct(db, request, slug) {
  const input = await readBody(request, MAX_PRODUCT_REQUEST);
  const current = slug ? await findProduct(db, slug) : null;
  if (slug && !current) throw new HttpError(404, 'Produit introuvable.');
  if (current && input.expectedVersion !== current.version) throw new HttpError(409, 'Le stock ou la fiche a changé. Rechargez le produit avant de modifier.');
  const product = validateProduct(input, current?.product);
  const data = JSON.stringify(product);
  const result = current
    ? await db.prepare('UPDATE products SET data=?, hidden=?, version=? WHERE slug=? AND version=?').bind(data, product.hidden ? 1 : 0, product.updatedAt, slug, current.version).run()
    : await db.prepare('INSERT OR IGNORE INTO products (slug,data,hidden,created_at,version) VALUES (?,?,?,?,?)').bind(product.slug, data, product.hidden ? 1 : 0, product.createdAt, product.updatedAt).run();
  if (!result.meta.changes) throw new HttpError(409, current ? 'Fiche modifiée. Rechargez le produit.' : 'Un produit porte déjà ce nom.');
  return json(current ? 200 : 201, {product});
}

async function productImage(db, slug, index) {
  const src = (await findProduct(db, slug))?.product.images[Number(index)];
  const inline = src?.match(/^data:(image\/(?:webp|png|jpeg));base64,(.+)$/);
  if (!inline) throw new HttpError(404, 'Image introuvable.');
  return new Response(Uint8Array.from(atob(inline[2]), c => c.charCodeAt(0)), {headers: {'Content-Type': inline[1], 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff'}});
}

/* ---------- Commandes ---------- */

/** Le prix, le nom et le stock viennent toujours du serveur, jamais du navigateur. */
export function validateOrder(data, catalogue = defaultCatalogue()) {
  if (!data || !Array.isArray(data.items) || !data.items.length || data.items.length > 30) throw new HttpError(400, 'Panier invalide.');
  const name = text(data.name, 2, 50), phone = text(data.phone, 6, 30), city = text(data.city || '', 0, 100), address = text(data.address, 4, 150), note = text(data.note || '', 0, 500);
  if (!name || !phone || !/^[+\d\s().-]+$/.test(phone) || city === null || !address || note === null) throw new HttpError(400, 'Veuillez vérifier les coordonnées.');
  const used = new Set();
  const items = data.items.map(x => {
    const p = catalogue.find(p => p.slug === x?.id);
    if (!p || p.hidden || isSoldOut(p)) throw new HttpError(400, 'Article invalide.');
    const sizes = Object.keys(p.stockBySize);
    const size = x.size || (sizes.length === 1 ? sizes[0] : '');
    const key = JSON.stringify([p.slug, size]);
    if (used.has(key) || !Object.hasOwn(p.stockBySize, size) || !Number.isInteger(x.quantity) || x.quantity < 1 || x.quantity > 10) throw new HttpError(400, 'Article invalide.');
    if (x.quantity > p.stockBySize[size]) throw new HttpError(409, `Stock insuffisant pour ${p.name}.`);
    used.add(key);
    return {id: p.slug, name: p.name, size, quantity: x.quantity, price: p.price, image: p.images.length ? imageUrl(p, 0) : null, crop: p.images.length ? undefined : p.crop};
  });
  const subtotal = items.reduce((s, x) => s + x.price * x.quantity, 0);
  return {name, phone, city, address, note, items, subtotal, shipping: shippingFee, total: subtotal + shippingFee};
}

/** Les anciennes commandes « DEMO » sont affichées comme nouvelles. */
function toOrder(raw) {
  return {
    id: raw.id,
    customer: {fullName: raw.name, phone: raw.phone, city: raw.city || '', address: raw.address || '', notes: raw.note || ''},
    items: raw.items.map(({id, name, size, quantity, price, image, crop}) => ({slug: id, name, size: size || '', quantity, price, image: image || null, crop: crop || seed.find(p => p.id === id)?.crop})),
    shipping: raw.shipping, total: raw.total,
    status: STATUSES.includes(raw.status) ? raw.status : 'pending',
    createdAt: raw.createdAt, updatedAt: raw.updatedAt || raw.createdAt
  };
}
const loadOrders = async db => (await db.prepare('SELECT payload FROM orders ORDER BY created_at DESC LIMIT 1000').all()).results.map(r => toOrder(JSON.parse(r.payload)));

async function orderRow(db, id) {
  const row = await db.prepare('SELECT payload FROM orders WHERE id=?').bind(id).first();
  if (!row) throw new HttpError(404, 'Commande introuvable.');
  return row.payload;
}

/** Le stock est déduit au passage à « Livrée » et rendu si la commande quitte ce statut. */
async function changeStatus(db, id, status) {
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Statut invalide.');
  const before = await orderRow(db, id);
  const order = JSON.parse(before);
  const current = toOrder(order).status;
  if (status === current) return;
  const debit = status === 'delivered';
  const restore = current === 'delivered' && order.stockMovement === true;
  const next = {...order, status, updatedAt: new Date().toISOString(), rev: crypto.randomUUID()};
  if (debit) next.stockMovement = true;
  if (restore) delete next.stockMovement;
  const after = JSON.stringify(next);
  const conflict = () => new HttpError(409, 'Commande ou stock modifié. Actualisez et réessayez.');

  if (!debit && !restore) {
    const result = await db.prepare('UPDATE orders SET payload=? WHERE id=? AND payload=?').bind(after, id, before).run();
    if (!result.meta.changes) throw conflict();
    return;
  }

  const patches = [];
  for (const slug of new Set(order.items.map(i => i.id))) {
    const found = await findProduct(db, slug);
    if (!found) throw new HttpError(409, 'Un produit de cette commande est introuvable.');
    const {product, version} = found;
    const stock = {...product.stockBySize};
    for (const item of order.items.filter(i => i.id === slug)) {
      const size = item.size || 'Unique';
      const available = Object.hasOwn(stock, size) ? stock[size] : 0;
      const value = available + (debit ? -item.quantity : item.quantity);
      if (value < 0) throw new HttpError(409, `Stock insuffisant pour ${item.name} · taille ${size} (${available} disponible(s)).`);
      if (value > MAX_STOCK) throw new HttpError(409, 'Quantité hors limites pour ' + item.name);
      stock[size] = value;
    }
    const updatedAt = Math.max(Date.now(), version + 1);
    patches.push({slug, version, updatedAt, data: JSON.stringify({...product, stockBySize: stock, updatedAt})});
  }
  // Transaction : la commande ne change que si aucune fiche n'a été modifiée entre-temps.
  const versions = JSON.stringify(Object.fromEntries(patches.map(p => [p.slug, p.version])));
  const [result] = await db.batch([
    db.prepare('UPDATE orders SET payload=? WHERE id=? AND payload=? AND (SELECT count(*) FROM json_each(?) v JOIN products p ON p.slug=v.key AND p.version=v.value)=?').bind(after, id, before, versions, patches.length),
    ...patches.map(p => db.prepare('UPDATE products SET data=?, version=? WHERE slug=? AND EXISTS (SELECT 1 FROM orders WHERE id=? AND payload=?)').bind(p.data, p.updatedAt, p.slug, id, after))
  ]);
  if (!result.meta.changes) throw conflict();
}

/* ---------- Clients et tableau de bord ---------- */

/** « 06… », « +212 6… » ou avec des espaces : un seul client. */
const phoneKey = phone => String(phone || '').replace(/[^0-9]/g, '').replace(/^(00)?212/, '0');

export function buildClients(orders, removed = {}) {
  const clients = new Map();
  // Commandes de la plus récente à la plus ancienne : la première donne le nom à jour.
  for (const {customer, status, total, createdAt, id} of orders) {
    const key = phoneKey(customer.phone) || id;
    const at = Date.parse(createdAt);
    if (at <= (removed[key] ?? -1)) continue;
    const client = clients.get(key) ?? {id: key, name: customer.fullName, phone: customer.phone, city: [customer.address, customer.city].filter(Boolean).join(' '), orders: 0, total: 0, last: at};
    client.orders += 1;
    if (status !== 'cancelled') client.total += total;
    clients.set(key, client);
  }
  return [...clients.values()].sort((a, b) => b.last - a.last);
}

async function clientList(db) {
  const removed = (await db.prepare('SELECT client_key, removed_at FROM client_removals').all()).results;
  return buildClients(await loadOrders(db), Object.fromEntries(removed.map(r => [r.client_key, r.removed_at])));
}

async function dashboard(db) {
  const orders = await loadOrders(db);
  const latest = orders[0];
  return {
    sales: orders.filter(o => o.status === 'delivered').reduce((s, o) => s + o.total, 0),
    orders: orders.length,
    products: (await db.prepare('SELECT count(*) AS n FROM products WHERE hidden=0').first()).n,
    clients: (await clientList(db)).length,
    latest: latest ? {id: latest.id, name: latest.customer.fullName, total: latest.total, createdAt: latest.createdAt} : null
  };
}

/* ---------- Authentification ---------- */

const configured = env => typeof env.ADMIN_TOKEN === 'string' && env.ADMIN_TOKEN.length >= 12;
const sha256 = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(b => b.toString(16).padStart(2, '0')).join('');
// Comparaison de condensats : la durée ne renseigne pas sur la clé.
const sameSecret = async (a, b) => await sha256(a) === await sha256(b);
const readToken = request => new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9-]+)`).exec(request.headers.get('cookie') || '')?.[1];
const cookie = (request, value, age) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
const clientIp = request => request.headers.get('CF-Connecting-IP') || 'local';

async function rateLimit(db, key, limit, seconds) {
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare('INSERT INTO rate_limits (key,count,reset_at) VALUES (?1,1,?3) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset_at<=?2 THEN 1 ELSE count+1 END, reset_at=CASE WHEN reset_at<=?2 THEN ?3 ELSE reset_at END RETURNING count').bind(key, now, now + seconds).first();
  if (row.count > limit) throw new HttpError(429, 'Trop de tentatives. Réessayez plus tard.');
}

async function isAdmin(request, env) {
  const token = readToken(request);
  if (!token || !configured(env)) return false;
  return !!await env.DB.prepare('SELECT 1 FROM admin_sessions WHERE token_hash=? AND expires_at>?').bind(await sha256(token + env.ADMIN_TOKEN), Math.floor(Date.now() / 1000)).first();
}

async function login(request, env) {
  if (!configured(env)) throw new HttpError(503, 'Accès administrateur non configuré (ADMIN_TOKEN, 12 caractères minimum).');
  await rateLimit(env.DB, 'admin:' + clientIp(request), 8, 900);
  const {password} = await readBody(request, 1000);
  if (typeof password !== 'string' || !await sameSecret(password, env.ADMIN_TOKEN)) throw new HttpError(401, 'Mot de passe incorrect.');
  const token = crypto.randomUUID() + crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000), ttl = 8 * 3600;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at<=?').bind(now),
    env.DB.prepare('INSERT INTO admin_sessions (token_hash,expires_at) VALUES (?,?)').bind(await sha256(token + env.ADMIN_TOKEN), now + ttl)
  ]);
  return json(200, {ok: true}, {'Set-Cookie': cookie(request, token, ttl)});
}

/* ---------- Notifications push ---------- */

const base64url = value => btoa(String.fromCharCode(...(typeof value === 'string' ? new TextEncoder().encode(value) : value))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function vapidHeader(env, endpoint, origin) {
  const data = base64url(JSON.stringify({typ: 'JWT', alg: 'ES256'})) + '.' + base64url(JSON.stringify({aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || origin}));
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE_JWK), {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, new TextEncoder().encode(data));
  return `vapid t=${data}.${base64url(new Uint8Array(signature))}, k=${env.VAPID_PUBLIC_KEY}`;
}

/** Empêche d'utiliser l'abonnement comme relais HTTP vers une adresse quelconque. */
export function validPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint), host = url.hostname;
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || url.pathname === '/') return false;
    return host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' || host.endsWith('.push.services.mozilla.com') || host === 'web.push.apple.com' || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');
  } catch { return false; }
}

const notificationsOn = async db => (await db.prepare("SELECT value FROM meta WHERE key='notifications'").first())?.value !== '0';

async function notifyAdmins(env, origin) {
  if (!env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY || !await notificationsOn(env.DB)) return;
  const {results} = await env.DB.prepare('SELECT endpoint FROM admin_devices').all();
  const outcomes = await Promise.allSettled(results.filter(r => validPushEndpoint(r.endpoint)).map(async ({endpoint}) => {
    const response = await fetch(endpoint, {method: 'POST', redirect: 'error', headers: {Authorization: await vapidHeader(env, endpoint, origin), TTL: '86400', Urgency: 'high'}});
    if (response.status === 404 || response.status === 410) await env.DB.prepare('DELETE FROM admin_devices WHERE endpoint=?').bind(endpoint).run();
    else if (!response.ok) console.error('Echec notification push', response.status);
  }));
  if (outcomes.some(o => o.status === 'rejected')) console.error('Echec notification push');
}

/* ---------- Routage ---------- */

async function adminRoute(request, env, resource, id) {
  const db = env.DB, method = request.method;
  switch (`${method} ${resource}${id ? '/:id' : ''}`) {
    case 'GET dashboard': return json(200, await dashboard(db));
    case 'GET products': {
      const {results} = await db.prepare('SELECT data, version FROM products ORDER BY created_at DESC').all();
      return json(200, {products: results.map(r => ({...JSON.parse(r.data), version: r.version}))});
    }
    case 'POST products': return saveProduct(db, request);
    case 'PUT products/:id': return saveProduct(db, request, id);
    case 'DELETE products/:id':
      await db.prepare('DELETE FROM products WHERE slug=?').bind(id).run();
      return json(200, {ok: true});
    case 'GET orders': return json(200, {orders: await loadOrders(db)});
    case 'PATCH orders/:id':
      await changeStatus(db, id, (await readBody(request, 1000)).status);
      return json(200, {ok: true});
    case 'DELETE orders/:id': {
      const {status} = await readBody(request, 1000);
      const payload = await orderRow(db, id);
      const result = toOrder(JSON.parse(payload)).status === status && await db.prepare('DELETE FROM orders WHERE id=? AND payload=?').bind(id, payload).run();
      if (!result || !result.meta.changes) throw new HttpError(409, 'Commande modifiée ou déjà supprimée. Actualisez la liste.');
      return json(200, {ok: true});
    }
    case 'GET clients': return json(200, {clients: await clientList(db)});
    case 'DELETE clients': {
      const {key} = await readBody(request, 1000);
      if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(key)) throw new HttpError(400, 'Client invalide.');
      await db.prepare('INSERT INTO client_removals (client_key,removed_at) VALUES (?,?) ON CONFLICT(client_key) DO UPDATE SET removed_at=excluded.removed_at').bind(key, Date.now()).run();
      return json(200, {ok: true});
    }
    case 'GET messages': {
      const {results} = await db.prepare('SELECT payload FROM messages ORDER BY created_at DESC LIMIT 500').all();
      return json(200, {messages: results.map(r => JSON.parse(r.payload))});
    }
    case 'GET preferences': return json(200, {notifications: await notificationsOn(db)});
    case 'POST preferences': {
      const {notifications} = await readBody(request, 1000);
      await db.prepare("INSERT INTO meta (key,value) VALUES ('notifications',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(notifications === true ? '1' : '0').run();
      return json(200, {ok: true});
    }
    case 'GET push-key':
      if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) throw new HttpError(503, 'Notifications push non configurées (clés VAPID absentes).');
      return json(200, {publicKey: env.VAPID_PUBLIC_KEY});
    case 'POST push-subscribe': {
      const {endpoint} = await readBody(request, 4000);
      if (typeof endpoint !== 'string' || endpoint.length > 2000 || !validPushEndpoint(endpoint)) throw new HttpError(400, 'Abonnement invalide.');
      await db.prepare('INSERT OR REPLACE INTO admin_devices (endpoint,created_at) VALUES (?,?)').bind(endpoint, Date.now()).run();
      return json(200, {ok: true});
    }
    default: throw new HttpError(404, 'Endpoint inconnu.');
  }
}

async function route(request, env, context) {
  const url = new URL(request.url), method = request.method;
  const origin = request.headers.get('origin');
  if (method !== 'GET' && origin && origin !== url.origin) throw new HttpError(403, 'Origine refusée.');
  const parts = url.pathname.split('/').slice(2).map(decodeURIComponent);
  const [resource, id, extra, index] = parts;

  // Ancien accès par clé (Bearer), conservé.
  if (resource === 'admin' && parts.length === 1 && method === 'GET') {
    if (!configured(env) || !await sameSecret(request.headers.get('authorization') || '', 'Bearer ' + env.ADMIN_TOKEN)) throw new HttpError(401, 'Clé invalide ou administration non configurée.');
    await ensureSchema(env.DB);
    const read = async table => (await env.DB.prepare(`SELECT payload FROM ${table} ORDER BY created_at DESC LIMIT 500`).all()).results.map(r => JSON.parse(r.payload));
    return json(200, {orders: await read('orders'), messages: await read('messages')});
  }

  await ensureSchema(env.DB);

  if (resource === 'auth') {
    if (method === 'POST' && id === 'admin') return login(request, env);
    if (method === 'GET' && id === 'me') return json(200, {admin: await isAdmin(request, env)});
    if (method === 'POST' && id === 'logout') {
      const token = readToken(request);
      if (token) await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(await sha256(token + env.ADMIN_TOKEN)).run();
      return json(200, {ok: true}, {'Set-Cookie': cookie(request, '', 0)});
    }
  }
  if (resource === 'admin') {
    if (!await isAdmin(request, env)) throw new HttpError(401, 'Connexion requise.');
    if (parts.length > 3) throw new HttpError(404, 'Endpoint inconnu.');
    return adminRoute(request, env, id, extra);
  }
  if (resource === 'products' && method === 'GET') {
    if (parts.length === 1) return json(200, {products: (await loadProducts(env.DB)).filter(p => !p.hidden).map(publicProduct)});
    if (extra === 'image') return productImage(env.DB, id, index);
  }
  if (resource === 'orders' && parts.length === 1 && method === 'POST') {
    await rateLimit(env.DB, 'order:' + clientIp(request), 60, 3600);
    const body = await readBody(request);
    const order = validateOrder(body, await loadProducts(env.DB));
    const record = {id: 'BN-' + crypto.randomUUID().toUpperCase(), createdAt: new Date().toISOString(), status: 'pending', ...order};
    await env.DB.prepare('INSERT INTO orders (id,created_at,payload) VALUES (?,?,?)').bind(record.id, record.createdAt, JSON.stringify(record)).run();
    const push = notifyAdmins(env, url.origin).catch(() => console.error('Echec notification push'));
    context?.waitUntil(push);
    return json(201, {id: record.id, total: record.total});
  }
  if (resource === 'contact' && parts.length === 1 && method === 'POST') {
    await rateLimit(env.DB, 'contact:' + clientIp(request), 20, 3600);
    const data = await readBody(request);
    const name = text(data.name, 2, 100), email = text(data.email, 5, 200), message = text(data.message, 2, 1500);
    if (!name || !email || !/^\S+@\S+\.\S+$/.test(email) || !message) throw new HttpError(400, 'Message invalide.');
    const record = {id: crypto.randomUUID(), createdAt: new Date().toISOString(), name, email, message};
    await env.DB.prepare('INSERT INTO messages (id,created_at,payload) VALUES (?,?,?)').bind(record.id, record.createdAt, JSON.stringify(record)).run();
    return json(201, {ok: true});
  }
  throw new HttpError(404, 'Endpoint inconnu.');
}

export async function handleApi(request, env, context) {
  try {
    return await route(request, env, context);
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, {error: error.message});
    console.error('Benore request failed', error);
    return json(500, {error: 'Erreur serveur.'});
  }
}
