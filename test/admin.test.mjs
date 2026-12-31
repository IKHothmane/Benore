import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';
import {localDatabase} from '../server.mjs';
import {vapidHeader, validPushEndpoint} from '../api.js';

const TOKEN = 'test-only-admin-token';
const BASE = 'https://benore.test';
const PHOTO = 'data:image/png;base64,iVBORw0KGgo=';

// Le Worker réel, avec une base en mémoire à la place de D1.
function setup() {
  const env = {DB: localDatabase(':memory:'), ADMIN_TOKEN: TOKEN};
  let cookie = '';
  const call = async (path, method = 'GET', body, headers = {}) => {
    const res = await worker.fetch(new Request(BASE + path, {method, headers: {'Content-Type': 'application/json', cookie, ...headers}, body: body ? JSON.stringify(body) : undefined}), env, {waitUntil() {}});
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return {status: res.status, headers: res.headers, data: res.headers.get('content-type')?.includes('json') ? await res.json() : null};
  };
  return {env, call, login: () => call('/api/auth/admin', 'POST', {password: TOKEN})};
}
const customer = (items, extra = {}) => ({name: 'Client Test', phone: '0600000000', address: 'Adresse fictive', items, ...extra});
const productOf = async (call, slug) => (await call('/api/admin/products')).data.products.find(p => p.slug === slug);
const save = (call, p, changes) => call('/api/admin/products/' + p.slug, 'PUT', {...p, ...changes, expectedVersion: p.version});

test('toutes les routes admin exigent une session', async () => {
  const {call} = setup();
  for (const [method, path] of [['GET', 'dashboard'], ['GET', 'products'], ['POST', 'products'], ['PUT', 'products/crystal'], ['DELETE', 'products/crystal'], ['GET', 'orders'], ['PATCH', 'orders/x'], ['DELETE', 'orders/x'], ['GET', 'clients'], ['DELETE', 'clients'], ['GET', 'messages'], ['GET', 'preferences'], ['POST', 'preferences'], ['GET', 'push-key'], ['POST', 'push-subscribe']])
    assert.equal((await call('/api/admin/' + path, method, method === 'GET' ? undefined : {})).status, 401, method + ' ' + path);
});

test('connexion, déconnexion, origine et limite d’essais', async () => {
  const {call, login} = setup();
  assert.equal((await call('/api/auth/admin', 'POST', {password: 'mauvais'})).status, 401);
  const ok = await login();
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Strict.*Secure/);
  assert.equal((await call('/api/auth/me')).data.admin, true);
  assert.equal((await call('/api/admin/preferences', 'POST', {notifications: false}, {Origin: 'https://ailleurs.test'})).status, 403);
  await call('/api/auth/logout', 'POST');
  assert.equal((await call('/api/admin/dashboard')).status, 401);
  for (let i = 0; i < 8; i++) await call('/api/auth/admin', 'POST', {password: 'mauvais'});
  assert.equal((await login()).status, 429);
});

test('un produit modifié change la boutique et le prix de commande', async () => {
  const {call, login} = setup();
  assert.equal((await call('/api/products')).data.products.length, 10);
  await login();
  const emerald = await productOf(call, 'emerald');
  assert.equal((await save(call, emerald, {price: 300})).status, 200);
  assert.equal((await save(call, emerald, {price: 400})).status, 409, 'version périmée');
  assert.equal((await call('/api/products')).data.products.find(p => p.id === 'emerald').price, 300);
  assert.equal((await call('/api/orders', 'POST', customer([{id: 'emerald', quantity: 2}], {total: 1}))).data.total, 625);

  await save(call, await productOf(call, 'emerald'), {hidden: true});
  assert.equal((await call('/api/products')).data.products.some(p => p.id === 'emerald'), false);
  assert.equal((await call('/api/orders', 'POST', customer([{id: 'emerald', quantity: 1}]))).status, 400);
});

test('création avec photo et tailles, puis suppression définitive', async () => {
  const {call, login} = setup();
  await login();
  const input = {name: 'Perle d’Été', family: 'Blanc', color: '#ffffff', accent: '#000', price: 120, badge: 'Nouveaute', images: [PHOTO], stockBySize: {'40 cm': 2, '45 cm': 0}};
  assert.equal((await call('/api/admin/products', 'POST', {...input, images: []})).status, 400);
  assert.equal((await call('/api/admin/products', 'POST', {...input, images: ['https://ailleurs.test/x.png']})).status, 400);
  assert.equal((await call('/api/admin/products', 'POST', input)).status, 201);
  assert.equal((await call('/api/admin/products', 'POST', input)).status, 409);
  const [first] = (await call('/api/products')).data.products;
  assert.equal(first.id, 'perle-d-ete');
  assert.match(first.images[0], /\/api\/products\/perle-d-ete\/image\/0\?v=/);
  assert.equal((await call(first.images[0])).status, 200);
  assert.equal((await call('/api/orders', 'POST', customer([{id: first.id, size: '45 cm', quantity: 1}]))).status, 409);
  assert.equal((await call('/api/orders', 'POST', customer([{id: first.id, size: '40 cm', quantity: 2}]))).status, 201);
  await call('/api/admin/products/' + first.id, 'DELETE', {});
  await call('/api/admin/products/crystal', 'DELETE', {});
  assert.equal((await call('/api/products')).data.products.length, 9, 'le catalogue initial ne revient pas');
});

test('statuts, stock, tableau de bord, clients et suppression', async () => {
  const {call, login} = setup();
  const {id} = (await call('/api/orders', 'POST', customer([{id: 'ruby', quantity: 3}]))).data;
  await login();
  const stock = async () => (await productOf(call, 'ruby')).stockBySize.Unique;
  const set = status => call('/api/admin/orders/' + id, 'PATCH', {status});
  for (const status of ['waiting', 'processing', 'shipped']) assert.equal((await set(status)).status, 200);
  assert.equal(await stock(), 10);
  await set('delivered');
  await set('delivered');
  assert.equal(await stock(), 7);
  assert.equal((await call('/api/admin/dashboard')).data.sales, 772);
  await set('cancelled');
  assert.equal(await stock(), 10);
  assert.equal((await set('inconnu')).status, 400);

  await save(call, await productOf(call, 'ruby'), {stockBySize: {Unique: 1}});
  assert.equal((await set('delivered')).status, 409);
  assert.equal(await stock(), 1);
  assert.equal((await call('/api/admin/orders')).data.orders[0].status, 'cancelled');

  const [client] = (await call('/api/admin/clients')).data.clients;
  assert.equal(client.total, 0);
  await call('/api/admin/clients', 'DELETE', {key: client.id});
  assert.equal((await call('/api/admin/clients')).data.clients.length, 0);
  assert.equal((await call('/api/admin/orders/' + id, 'DELETE', {status: 'pending'})).status, 409);
  assert.equal((await call('/api/admin/orders/' + id, 'DELETE', {status: 'cancelled'})).status, 200);
  assert.equal((await call('/api/admin/orders')).data.orders.length, 0);
});

test('les anciennes commandes DEMO restent lisibles et livrables', async () => {
  const {env, call, login} = setup();
  await login();
  const old = {id: 'BN-ANCIENNE', createdAt: '2026-01-01T10:00:00.000Z', status: 'DEMO', name: 'Ancien Client', phone: '+212 600 000 000', city: '', address: 'Rue test', note: '', items: [{id: 'crystal', name: 'Crystal', quantity: 1, price: 199}], subtotal: 199, shipping: 25, total: 224};
  await env.DB.prepare('INSERT INTO orders (id,created_at,payload) VALUES (?,?,?)').bind(old.id, old.createdAt, JSON.stringify(old)).run();
  const [order] = (await call('/api/admin/orders')).data.orders;
  assert.equal(order.status, 'pending');
  assert.equal(order.customer.fullName, 'Ancien Client');
  assert.equal((await call('/api/admin/orders/' + old.id, 'PATCH', {status: 'delivered'})).status, 200);
  assert.equal((await productOf(call, 'crystal')).stockBySize.Unique, 9);
});

test('notifications push : adresses autorisées et signature VAPID', async () => {
  assert.equal(validPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(validPushEndpoint('https://exemple.test/abc'), false);
  const {privateKey} = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
  const header = await vapidHeader({VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey))}, 'https://fcm.googleapis.com/fcm/send/abc', BASE);
  assert.match(header, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=pub$/);
});
