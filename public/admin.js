const app = document.querySelector('#app');
const path = location.pathname.replace(/\/$/, '') || '/admin';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const money = n => new Intl.NumberFormat('fr-FR').format(n) + ' DH';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', box: 'M3 8l9-5 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8',
  cart: 'M5 8h14l1 13H4L5 8zM8.5 10V6.5a3.5 3.5 0 017 0V10', users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21v-1a6 6 0 0114 0v1M17 4a4 4 0 010 7M19 14a6 6 0 013 6',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6', bell: 'M6 9a6 6 0 0112 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 004 0', menu: 'M4 6h16M4 12h16M4 18h16'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

const NAV = [
  ['/admin', 'Tableau de bord', 'Accueil', 'home'], ['/admin/products', 'Produits', 'Produits', 'box'],
  ['/admin/orders', 'Commandes', 'Commandes', 'cart'], ['/admin/clients', 'Clients', 'Clients', 'users'], ['/admin/settings', 'Réglages', 'Réglages', 'settings']
];

const STATUS = {
  pending: {label: 'Nouvelle', next: ['processing', 'Confirmer']},
  waiting: {label: 'En attente', next: ['processing', 'Confirmer']},
  processing: {label: 'Confirmée', next: ['shipped', 'Mettre en livraison']},
  shipped: {label: 'En cours de livraison', short: 'En livraison', next: ['delivered', 'Marquer livrée']},
  delivered: {label: 'Livrée'},
  cancelled: {label: 'Annulée'}
};
const FLOW = ['pending', 'waiting', 'processing', 'shipped', 'delivered'];
const pill = status => `<span class="pill s-${status}">${STATUS[status].label}</span>`;

async function api(url, method = 'GET', body) {
  const res = await fetch('/api/' + url, {method, headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined});
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url.startsWith('admin/')) { loginPage(); throw Error(data.error || 'Connexion requise.'); }
  if (!res.ok) throw Error(data.error || 'Erreur serveur.');
  return data;
}

const main = () => $('#main');
const heading = (title, subtitle, action = '') => `<div class="head"><div><h1>${title}</h1><p class="muted">${subtitle}</p></div>${action}</div>`;
const stats = items => `<div class="stats">${items.map(([label, value, href]) => `<${href ? 'a href="' + href + '"' : 'div'} class="card stat"><strong>${esc(value)}</strong><span class="muted">${label}</span></${href ? 'a' : 'div'}>`).join('')}</div>`;
const empty = message => `<p class="card empty">${message}</p>`;
const alertBox = message => `<p class="error" role="alert">${esc(message)}</p>`;

/* ---------- Thème, installation, notifications ---------- */

const setTheme = theme => { document.documentElement.dataset.theme = theme; localStorage.setItem('benore-admin-theme', theme); };
document.documentElement.dataset.theme = localStorage.getItem('benore-admin-theme') || 'light';

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installEvent = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; });
addEventListener('appinstalled', () => { installEvent = null; $$('[data-install]').forEach(b => b.remove()); });
const installButton = () => standalone ? '' : '<button type="button" class="btn ghost block" data-install>Télécharger l’application</button>';
async function install() {
  if (installEvent) { const e = installEvent; installEvent = null; await e.prompt(); await e.userChoice; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  popup('Installer BENORE Admin', !isSecureContext ? 'Ouvrez cette page en HTTPS pour installer l’application.'
    : ios ? 'Dans Safari, touchez Partager, puis Sur l’écran d’accueil.'
      : 'Ouvrez le menu du navigateur et choisissez Installer l’application ou Ajouter à l’écran d’accueil.');
}
function popup(title, message) {
  const d = document.createElement('dialog');
  d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(message)}</p><form method="dialog"><button class="btn block">Fermer</button></form>`;
  document.body.append(d);
  d.onclose = () => d.remove();
  d.showModal();
}

const pushSupported = () => 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
const decodeKey = v => Uint8Array.from(atob(v.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
/** Vrai seulement si cet appareil a un abonnement valide avec les clés actuelles. */
let pushReady = false;
async function syncNotifications() {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!subscription) return false;
  const {publicKey} = await api('admin/push-key');
  const current = new Uint8Array(subscription.options.applicationServerKey || []), key = decodeKey(publicKey);
  if (current.length !== key.length || current.some((n, i) => n !== key[i])) return false;
  await api('admin/push-subscribe', 'POST', {endpoint: subscription.endpoint});
  return true;
}
/** Notification système tant que l'admin est ouvert ; même « tag » que le push pour ne pas doubler. */
async function systemNotification(body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const registration = await navigator.serviceWorker?.getRegistration();
  await registration?.showNotification('Nouvelle commande', {body, icon: '/assets/icons/icon-192.png', tag: 'admin-orders'});
}
async function enableNotifications() {
  if (!pushSupported()) throw Error('Ce navigateur ne gère pas les notifications. Sur iPhone, installez d’abord l’application sur l’écran d’accueil.');
  if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') throw Error('Notifications refusées. Autorisez-les dans les réglages du navigateur.');
  const {publicKey} = await api('admin/push-key');
  const key = decodeKey(publicKey);
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  const current = subscription && new Uint8Array(subscription.options.applicationServerKey || []);
  if (current && (current.length !== key.length || current.some((n, i) => n !== key[i]))) { await subscription.unsubscribe(); subscription = null; }
  subscription ??= await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
  await api('admin/push-subscribe', 'POST', {endpoint: subscription.endpoint});
  await api('admin/preferences', 'POST', {notifications: true});
  pushReady = true;
}

function toast(html) {
  $('#alert')?.remove();
  const box = document.createElement('div');
  box.id = 'alert';
  box.setAttribute('role', 'status');
  box.innerHTML = `<div>${html}</div><button type="button" aria-label="Fermer">×</button>`;
  box.querySelector('button').onclick = () => box.remove();
  document.body.append(box);
}
function beep() {
  try {
    const audio = new AudioContext(), tone = audio.createOscillator(), volume = audio.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.2, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.5);
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.5);
    tone.onended = () => audio.close();
  } catch { /* son bloqué tant que la page n'a pas été touchée */ }
}
/** Signale les nouvelles commandes tant que l'admin est ouvert. */
function watchOrders() {
  const check = async () => {
    try {
      const {latest} = await api('admin/dashboard');
      const seen = localStorage.getItem('benore-admin-last-order');
      const current = latest?.createdAt ?? '0';
      localStorage.setItem('benore-admin-last-order', seen && seen > current ? seen : current);
      if (!latest || !seen || current <= seen) return;
      toast(`<a href="/admin/orders?ref=${encodeURIComponent(latest.id)}"><strong>Nouvelle commande</strong><br>${esc(latest.name)} · ${money(latest.total)}</a>`);
      beep();
      if (!pushReady) await systemNotification('Une nouvelle commande est arrivée.');
    } catch { /* hors ligne : on réessaie au tour suivant */ }
  };
  check();
  setInterval(check, 20_000);
}

/* ---------- Connexion et structure ---------- */

function loginPage() {
  if ($('#login')) return;
  document.body.className = '';
  app.innerHTML = `<main class="access"><a class="brand" href="/">BENORE <span>LUXURY</span></a><form id="login" class="card"><h1>Administration</h1><label>Mot de passe<input name="password" type="password" autocomplete="current-password" required maxlength="200"></label><button type="button" class="link" id="show">Afficher le mot de passe</button><p class="error" role="alert" hidden></p><button class="btn block">Accéder à l’administration</button></form>${installButton()}</main>`;
  $('#show').onclick = () => { const i = $('[name=password]'), hidden = i.type === 'password'; i.type = hidden ? 'text' : 'password'; $('#show').textContent = (hidden ? 'Masquer' : 'Afficher') + ' le mot de passe'; };
  $('#login').onsubmit = async e => {
    e.preventDefault();
    const button = e.currentTarget.querySelector('.btn'), error = $('#login .error');
    button.disabled = true;
    error.hidden = true;
    try { await api('auth/admin', 'POST', {password: $('[name=password]').value}); location.reload(); }
    catch (err) { error.textContent = err.message; error.hidden = false; button.disabled = false; }
  };
}

async function logout() { await api('auth/logout', 'POST'); location.href = '/admin'; }

function shell(title, active) {
  const links = NAV.map(([href, label, , name]) => `<a href="${href}" ${href === active ? 'aria-current="page"' : ''}>${icon(name)}<span>${label}</span></a>`).join('');
  app.innerHTML = `<header class="top"><button type="button" class="icon" id="open-menu" aria-label="Ouvrir le menu admin">${icon('menu')}</button><strong>${title}</strong><button type="button" class="icon" id="bell" aria-label="Notifications">${icon('bell')}</button></header>
  <dialog id="drawer" aria-label="Menu admin"><div class="drawer-head"><div class="brand">BENORE <span>LUXURY</span></div><button type="button" class="icon" aria-label="Fermer le menu" id="close-menu">×</button></div><nav>${links}<a href="/admin/messages">${icon('users')}<span>Messages</span></a></nav><div class="drawer-foot">${installButton()}<a class="btn block" href="/admin/products/new">+ Nouveau produit</a><a class="btn ghost block" href="/">Voir la boutique</a><button type="button" class="link" data-logout>Déconnexion</button></div></dialog>
  <main id="main"><p class="card empty">Chargement…</p></main>
  <nav class="dock" aria-label="Navigation admin">${NAV.map(([href, , short, name]) => `<a href="${href}" ${href === active ? 'aria-current="page"' : ''}>${icon(name)}<span>${short}</span></a>`).join('')}</nav>`;
  $('#open-menu').onclick = () => $('#drawer').showModal();
  $('#close-menu').onclick = () => $('#drawer').close();
  $('#drawer').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };
  $('#bell').onclick = async () => {
    if (pushReady) { location.href = '/admin/orders'; return; }
    try { await enableNotifications(); toast('Notifications push activées, même lorsque l’application est fermée.'); }
    catch (err) { toast(esc(window.Notification?.permission === 'granted' ? 'Alertes actives tant que l’admin est ouvert. En arrière-plan : ' + err.message : err.message)); }
  };
}

/* ---------- Tableau de bord ---------- */

const niceMax = v => { if (v <= 4) return 4; const power = 10 ** Math.floor(Math.log10(v)); return [1, 2, 4, 5, 10].map(n => n * power).find(n => n >= v); };
const dayKey = d => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
const shortDate = d => d.toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});

function salesChart(orders, days, metric) {
  const today = new Date();
  const points = Array.from({length: days}, (_, i) => ({date: new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i)), amount: 0, count: 0}));
  const byDay = new Map(points.map(p => [dayKey(p.date), p]));
  for (const order of orders) {
    const point = byDay.get(dayKey(new Date(order.createdAt)));
    if (!point || order.status === 'cancelled') continue;
    point.amount += order.total;
    point.count += 1;
  }
  const amount = points.reduce((s, p) => s + p.amount, 0), count = points.reduce((s, p) => s + p.count, 0);
  const max = niceMax(Math.max(...points.map(p => p[metric])));
  const format = v => metric === 'amount' ? money(v) : v + ' commande(s)';
  const choice = (name, options, value) => `<div class="choice">${options.map(([v, label]) => `<button type="button" data-${name}="${v}" aria-pressed="${v === value}">${label}</button>`).join('')}</div>`;
  return `<div class="head"><div><h2>${metric === 'amount' ? 'Montant commandé' : 'Commandes'}</h2><p class="big">${metric === 'amount' ? money(amount) : count}</p><p class="muted small">${days} derniers jours · hors annulées${count ? ' · panier moyen ' + money(Math.round(amount / count)) : ''}</p></div><div class="row">${choice('metric', [['amount', 'DH'], ['count', 'Nombre']], metric)}${choice('days', [[7, '7 j'], [30, '30 j'], [90, '90 j']], days)}</div></div>
  <div class="chart">${points.map(p => `<button type="button" title="${shortDate(p.date)} : ${format(p[metric])}" aria-label="${shortDate(p.date)} : ${format(p[metric])}" data-point="${shortDate(p.date)} : ${format(p[metric])}"><span style="height:${p[metric] ? Math.max(2, p[metric] / max * 100) : 0}%"></span></button>`).join('')}</div>
  <div class="axis muted small"><span>${shortDate(points[0].date)}</span><span id="point">Max. ${format(max)}</span><span>Aujourd’hui</span></div>
  <details><summary>Voir les chiffres</summary>${count ? `<table><tr><th>Jour</th><th>Commandes</th><th>Montant</th></tr>${points.filter(p => p.count).map(p => `<tr><td>${shortDate(p.date)}</td><td>${p.count}</td><td>${money(p.amount)}</td></tr>`).join('')}</table>` : '<p class="muted">Aucune commande sur cette période.</p>'}</details>`;
}

function bars(title, note, rows, emptyText) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<section class="card"><h2>${title}</h2><p class="muted small">${note}</p>${rows.length ? `<ul class="bars">${rows.map(r => `<li><div><span>${esc(r.label)}</span><strong>${r.value}</strong></div><i><b class="${r.tone || ''}" style="width:${r.value / max * 100}%"></b></i></li>`).join('')}</ul>` : `<p class="muted empty">${emptyText}</p>`}</section>`;
}

async function dashboardPage() {
  const [data, {orders}] = await Promise.all([api('admin/dashboard'), api('admin/orders')]);
  const pending = orders.filter(o => o.status === 'pending').length;
  const products = new Map(), sizes = new Map();
  for (const order of orders.filter(o => o.status !== 'cancelled')) for (const item of order.items) {
    const p = products.get(item.slug) || {label: item.name, value: 0};
    p.value += item.quantity;
    products.set(item.slug, p);
    if (item.size) sizes.set(item.size, {label: 'Taille ' + item.size, value: (sizes.get(item.size)?.value || 0) + item.quantity});
  }
  const top = map => [...map.values()].sort((a, b) => b.value - a.value).slice(0, 5);
  main().innerHTML = heading('Tableau de bord', 'Aperçu de la boutique', '<a class="btn" href="/admin/products/new">+ Produit</a>')
    + stats([['Ventes livrées', money(data.sales), '/admin/orders'], ['Commandes', data.orders, '/admin/orders'], ['Produits visibles', data.products, '/admin/products'], ['Clients', data.clients, '/admin/clients']])
    + (pending ? `<a class="notice" href="/admin/orders">${pending} nouvelle(s) commande(s) à confirmer →</a>` : '')
    + '<section class="card" id="sales"></section><div class="columns">'
    + bars('Statut des commandes', orders.length + ' commande(s) au total', orders.length ? Object.entries(STATUS).map(([id, s]) => ({label: s.label, tone: 's-' + id, value: orders.filter(o => o.status === id).length})) : [], 'Aucune commande pour le moment.')
    + bars('Produits les plus commandés', 'Quantités, hors annulées', top(products), 'Aucune vente pour le moment.')
    + bars('Tailles les plus commandées', 'Utile pour le stock', top(sizes), 'Aucune taille commandée.')
    + `</div><section class="card"><div class="head"><h2>Dernières commandes</h2><a class="link" href="/admin/orders">Tout voir</a></div>${orders.length ? `<ul class="list">${orders.slice(0, 6).map(o => `<li><a href="/admin/orders?ref=${encodeURIComponent(o.id)}"><span><strong>${esc(o.customer.fullName)}</strong><br><span class="muted small">${esc(o.customer.city || o.customer.address)}</span></span><span class="end"><strong>${money(o.total)}</strong><br>${pill(o.status)}</span></a></li>`).join('')}</ul>` : '<p class="muted empty">Aucune commande pour le moment.</p>'}</section>`;
  let days = 7, metric = 'amount';
  const draw = () => { $('#sales').innerHTML = salesChart(orders, days, metric); };
  draw();
  $('#sales').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.point) { $('#point').textContent = b.dataset.point; return; }
    if (b.dataset.days) days = Number(b.dataset.days);
    if (b.dataset.metric) metric = b.dataset.metric;
    draw();
  };
}

/* ---------- Produits ---------- */

const stockOf = p => Object.values(p.stockBySize).reduce((a, b) => a + b, 0);
const stockState = p => stockOf(p) <= 0 ? 'out' : stockOf(p) <= 8 ? 'low' : 'ok';
const thumb = (image, crop, alt = '') => image ? `<img class="thumb" src="${esc(image)}" alt="${esc(alt)}" loading="lazy">`
  : crop ? `<span class="thumb crop" style="--w:${1254 / crop[2] * 100}%;--x:${-crop[0] / crop[2] * 100}%;--y:${-crop[1] / crop[3] * 100}%;--ratio:${crop[2]}/${crop[3]}"><img src="/assets/collection-reference.webp" alt="${esc(alt)}"></span>`
    : '<span class="thumb"></span>';

async function productsPage() {
  let {products} = await api('admin/products');
  const filters = [['all', 'Tous', () => true], ['online', 'En ligne', p => !p.hidden], ['hidden', 'Masqués', p => p.hidden], ['low', 'Stock faible', p => stockState(p) === 'low'], ['out', 'Rupture', p => stockState(p) === 'out']];
  let filter = 'all';
  main().innerHTML = heading('Mes produits', 'Stock, visibilité et contenu du catalogue', '<a class="btn" href="/admin/products/new">+ Ajouter</a>')
    + '<div id="stats"></div><input type="search" id="search" placeholder="Rechercher un produit" aria-label="Rechercher un produit"><div class="chips" id="filters" role="group" aria-label="Filtrer les produits"></div><p id="error"></p><div class="grid" id="list"></div><p class="muted small center" id="count"></p>';
  const count = id => products.filter(filters.find(f => f[0] === id)[2]).length;
  const draw = () => {
    const query = $('#search').value.trim().toLowerCase(), match = filters.find(f => f[0] === filter)[2];
    const visible = products.filter(p => match(p) && (!query || [p.name, p.slug, p.family].some(v => v.toLowerCase().includes(query))));
    $('#stats').innerHTML = stats([['Produits', count('all')], ['En ligne', count('online')], ['Stock faible', count('low')], ['Rupture', count('out')]]);
    $('#filters').innerHTML = filters.map(([id, label]) => `<button type="button" data-filter="${id}" aria-pressed="${id === filter}">${label} (${count(id)})</button>`).join('');
    $('#list').innerHTML = visible.length ? visible.map(p => `<article class="card product"><div class="row top-align">${thumb(p.images[0], p.crop, p.name)}<div><p class="muted small">${esc(p.family)}${p.hidden ? ' · Masqué' : ''}</p><h2>${esc(p.name)}</h2><p class="price">${money(p.price)}</p><span class="pill stock-${stockState(p)}">${stockOf(p)} en stock</span></div></div><div class="actions"><a class="btn ghost grow" href="/admin/products/edit?slug=${encodeURIComponent(p.slug)}">Modifier</a>${p.hidden ? '' : `<a class="btn ghost" href="/produit/${encodeURIComponent(p.slug)}" aria-label="Voir ${esc(p.name)} sur le site">Voir</a>`}<button type="button" class="btn danger" data-delete="${esc(p.slug)}" aria-label="Supprimer ${esc(p.name)}">Supprimer</button></div></article>`).join('')
      : empty(products.length ? 'Aucun produit ne correspond.' : 'Aucun produit pour le moment.');
    $('#count').textContent = products.length ? `${visible.length} sur ${products.length} produits` : '';
  };
  draw();
  $('#search').oninput = draw;
  main().onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.filter) { filter = b.dataset.filter; draw(); }
    if (b.dataset.delete) {
      const product = products.find(p => p.slug === b.dataset.delete);
      if (!confirm(`Supprimer "${product.name}" ? Cette action est irréversible.`)) return;
      try { await api('admin/products/' + encodeURIComponent(product.slug), 'DELETE'); products = products.filter(p => p !== product); draw(); }
      catch (err) { $('#error').innerHTML = alertBox(err.message); }
    }
  };
}

/** Réduit la photo jusqu'à tenir dans la base (environ 45 Ko). */
async function compress(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error('Formats acceptés : JPG, PNG et WebP.');
  if (file.size > 20 * 1024 * 1024) throw Error('Photo trop lourde : maximum 20 Mo avant compression.');
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  for (let side = 1100; side >= 300; side = Math.round(side * 0.8)) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7, 0.55]) {
      let out = canvas.toDataURL('image/webp', quality);
      if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', quality);
      if (out.length <= 60_000) { bitmap.close(); return out; }
    }
  }
  throw Error('Impossible de compresser cette photo. Essayez une autre image.');
}

async function productFormPage(slug) {
  const {products} = await api('admin/products');
  const initial = slug ? products.find(p => p.slug === slug) : null;
  if (slug && !initial) { main().innerHTML = empty('Produit introuvable. <a class="link" href="/admin/products">Retour aux produits</a>'); return; }
  const p = initial || {name: '', family: '', color: '#59182b', accent: '#c5a059', description: '', price: '', compareAtPrice: '', badge: 'Aucun', hidden: false, images: [], stockBySize: {Unique: 0}};
  let images = [...p.images], stock = {...p.stockBySize}, hidden = p.hidden, replacing = null, busy = false;

  main().innerHTML = heading(initial ? 'Édition produit' : 'Nouveau produit', initial ? esc(initial.name) : 'Ajouter un collier au catalogue') + `
  <form id="product" novalidate class="form">
    <section class="card"><h2>Photos</h2><p class="muted small">PNG, JPG, WebP · 5 photos max. · compression automatique. La première est la photo principale.</p>
      <div id="drop" class="drop" tabindex="0" role="button">Glisser-déposer ou toucher pour ajouter des photos</div>
      <input type="file" id="files" accept="image/png,image/jpeg,image/webp" multiple hidden>
      <ol id="photos" class="photos" aria-label="Ordre des photos"></ol></section>
    <section class="card"><h2>Informations de base</h2>
      <label>Nom du produit<input name="name" maxlength="160" value="${esc(p.name)}"></label>
      <label>Famille de couleur<input name="family" maxlength="40" list="families" value="${esc(p.family)}" placeholder="ex : Bleu, Vert, Rouge"></label>
      <datalist id="families">${[...new Set(products.map(x => x.family))].map(f => `<option value="${esc(f)}">`).join('')}</datalist>
      <div class="row"><label>Couleur principale<input type="color" name="color" value="${esc(longHex(p.color))}"></label><label>Couleur secondaire<input type="color" name="accent" value="${esc(longHex(p.accent))}"></label></div>
      <label>Prix de vente (DH)<input type="number" name="price" min="0" step="0.01" inputmode="decimal" value="${esc(p.price)}"></label>
      <label>Prix avant solde (DH)<input type="number" name="compareAtPrice" min="0" step="0.01" inputmode="decimal" value="${esc(p.compareAtPrice || '')}"></label>
      <label>Statut produit<select name="badge">${[['Aucun', 'Aucun'], ['Nouveaute', 'Nouveauté'], ['Solde', 'Solde'], ['Rupture', 'Rupture']].map(([v, l]) => `<option value="${v}" ${v === p.badge ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Visibilité<button type="button" class="btn ghost" id="visibility"></button></label>
      <label>Description du produit (optionnel)<textarea name="description" rows="4" maxlength="4000">${esc(p.description)}</textarea></label></section>
    <section class="card"><div class="head"><h2>Stock par taille</h2><span class="pill" id="total"></span></div><p class="muted small">Indiquez la quantité disponible. Une taille à zéro est indisponible. « Unique » convient à un collier sans taille.</p>
      <div id="sizes" class="sizes"></div>
      <div class="row"><input id="custom" maxlength="24" placeholder="Autre taille (ex : 45 cm)" aria-label="Autre taille"><button type="button" class="btn ghost" id="add-size">Ajouter</button></div>
      <button type="button" class="btn ghost block" id="fill">Mettre les tailles vides à 1</button></section>
    <p class="error" role="alert" id="failure" hidden></p>
    <button class="btn block" id="save">${initial ? 'Enregistrer les modifications' : 'Publier le produit'}</button>
    <a class="btn ghost block" href="/admin/products">Annuler</a>
  </form>`;

  const fail = message => { const f = $('#failure'); f.textContent = message; f.hidden = !message; };
  const move = (from, to) => { if (to < 0 || to >= images.length) return; const [photo] = images.splice(from, 1); images.splice(to, 0, photo); drawPhotos(); };
  const drawPhotos = () => {
    $('#photos').innerHTML = images.length ? images.map((src, i) => `<li draggable="true" data-index="${i}"><button type="button" data-replace="${i}" aria-label="Remplacer la photo ${i + 1}"><img src="${esc(src)}" alt=""></button><span class="grow">${i ? 'Photo ' + (i + 1) : 'Photo principale'}</span><button type="button" data-first="${i}" aria-label="Définir comme principale" aria-pressed="${!i}">★</button><button type="button" data-up="${i}" aria-label="Monter" ${i ? '' : 'disabled'}>↑</button><button type="button" data-down="${i}" aria-label="Descendre" ${i < images.length - 1 ? '' : 'disabled'}>↓</button><button type="button" data-remove="${i}" aria-label="Supprimer la photo ${i + 1}">×</button></li>`).join('')
      : p.crop ? `<li>${thumb(null, p.crop)}<span class="grow muted">Photo d’origine de la collection (conservée tant que vous n’en ajoutez pas).</span></li>` : '';
  };
  const total = () => { $('#total').textContent = stockOf({stockBySize: stock}) + ' en stock'; };
  const drawSizes = () => {
    $('#sizes').innerHTML = Object.entries(stock).map(([size, q]) => `<label><span>${esc(size)}</span><input type="number" min="0" max="10000" step="1" inputmode="numeric" data-size="${esc(size)}" value="${q || ''}" placeholder="0" aria-label="Stock taille ${esc(size)}">${size === 'Unique' && Object.keys(stock).length === 1 ? '' : `<button type="button" data-drop-size="${esc(size)}" aria-label="Retirer la taille ${esc(size)}">×</button>`}</label>`).join('');
    total();
  };
  const drawVisibility = () => { $('#visibility').textContent = hidden ? 'Produit masqué' : 'Produit visible'; $('#visibility').setAttribute('aria-pressed', String(!hidden)); };
  drawPhotos(); drawSizes(); drawVisibility();

  async function addFiles(files) {
    const list = [...files];
    if (!list.length || busy) return;
    if (replacing === null && images.length + list.length > 5) return fail('Maximum 5 photos par produit.');
    busy = true; fail(''); $('#save').disabled = true; $('#drop').textContent = 'Compression des photos…';
    try {
      for (const file of list) {
        const photo = await compress(file);
        if (replacing !== null) { images[replacing] = photo; break; }
        if (!images.includes(photo)) images.push(photo);
      }
    } catch (err) { fail(err.message); }
    busy = false; replacing = null; $('#save').disabled = false; $('#drop').textContent = 'Glisser-déposer ou toucher pour ajouter des photos';
    drawPhotos();
  }
  const pick = index => { replacing = index; $('#files').multiple = index === null; $('#files').click(); };
  $('#drop').onclick = () => pick(null);
  $('#drop').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(null); } };
  $('#drop').ondragover = e => e.preventDefault();
  $('#drop').ondrop = e => { e.preventDefault(); replacing = null; addFiles(e.dataTransfer.files); };
  $('#files').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  let dragged = null;
  $('#photos').ondragstart = e => { dragged = Number(e.target.closest('li')?.dataset.index); };
  $('#photos').ondragover = e => e.preventDefault();
  $('#photos').ondrop = e => { e.preventDefault(); const to = e.target.closest('li')?.dataset.index; if (to !== undefined && dragged !== null) move(dragged, Number(to)); dragged = null; };
  $('#photos').onclick = e => {
    const d = e.target.closest('button')?.dataset;
    if (!d) return;
    if (d.replace) pick(Number(d.replace));
    if (d.first) move(Number(d.first), 0);
    if (d.up) move(Number(d.up), Number(d.up) - 1);
    if (d.down) move(Number(d.down), Number(d.down) + 1);
    if (d.remove) { images.splice(Number(d.remove), 1); drawPhotos(); }
  };
  $('#visibility').onclick = () => { hidden = !hidden; drawVisibility(); };
  $('#sizes').oninput = e => {
    const size = e.target.dataset.size, value = Number(e.target.value);
    if (size && Number.isSafeInteger(value) && value >= 0 && value <= 10000) { stock[size] = value; total(); }
  };
  $('#sizes').onclick = e => { const size = e.target.closest('button')?.dataset.dropSize; if (size) { delete stock[size]; if (!Object.keys(stock).length) stock.Unique = 0; drawSizes(); } };
  const addSize = () => {
    const size = $('#custom').value.trim();
    if (!size || Object.hasOwn(stock, size) || ['__proto__', 'constructor', 'prototype'].includes(size.toLowerCase()) || Object.keys(stock).length >= 40) return;
    // La taille « Unique » vide laisse la place aux vraies tailles.
    if (stock.Unique === 0) delete stock.Unique;
    stock[size] = 1; $('#custom').value = ''; drawSizes();
  };
  $('#add-size').onclick = addSize;
  $('#custom').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addSize(); } };
  $('#fill').onclick = () => { for (const size in stock) stock[size] ||= 1; drawSizes(); };
  $('#product').onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const issues = [];
    if (!data.name.trim()) issues.push('Saisissez le nom du produit.');
    if (!data.family.trim()) issues.push('Indiquez la famille de couleur.');
    if (!images.length && !p.crop) issues.push('Ajoutez au moins une photo.');
    if (!(Number(data.price) > 0)) issues.push('Indiquez un prix de vente supérieur à zéro.');
    if (issues.length) return fail(issues.join(' '));
    busy = true; fail(''); $('#save').disabled = true; $('#save').textContent = 'Enregistrement…';
    try {
      const body = {...data, price: Number(data.price), compareAtPrice: Number(data.compareAtPrice || 0), hidden, images, stockBySize: stock, expectedVersion: initial?.version};
      await api(initial ? 'admin/products/' + encodeURIComponent(initial.slug) : 'admin/products', initial ? 'PUT' : 'POST', body);
      location.href = '/admin/products';
    } catch (err) {
      busy = false; $('#save').disabled = false; $('#save').textContent = 'Réessayer'; fail(err.message);
    }
  };
}
function longHex(c) { return c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c; }

/* ---------- Commandes ---------- */

const relative = date => {
  const minutes = Math.floor((Date.now() - Date.parse(date)) / 60000);
  if (minutes < 1) return 'À l’instant';
  if (minutes < 60) return `Il y a ${minutes} min`;
  if (minutes < 1440) return `Il y a ${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return days === 1 ? 'Hier' : `Il y a ${days} j`;
};
const phoneLinks = phone => {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  return digits ? {tel: 'tel:' + String(phone).replace(/[^0-9+]/g, ''), wa: 'https://wa.me/' + (/^0[0-9]{9}$/.test(digits) ? '212' + digits.slice(1) : digits)} : null;
};

function orderCard(o) {
  const c = o.customer, links = phoneLinks(c.phone), step = FLOW.indexOf(o.status), next = STATUS[o.status].next;
  const shipping = o.shipping ?? Math.max(0, o.total - o.items.reduce((s, i) => s + i.price * i.quantity, 0));
  const actions = o.status === 'cancelled' ? `<button type="button" class="btn ghost block" data-status="pending">Réactiver la commande</button>` : `
    <div class="steps" role="group" aria-label="Statut de la commande de ${esc(c.fullName)}">${FLOW.map((id, i) => `<button type="button" data-status="${id}" aria-pressed="${i === step}" class="${i < step ? 'done' : ''}"><span>${i < step ? '✓' : i + 1}</span>${STATUS[id].short || STATUS[id].label}</button>`).join('')}</div>
    <div class="actions">${next ? `<button type="button" class="btn grow" data-status="${next[0]}">${next[1]}</button>` : ''}${o.status === 'pending' ? '<button type="button" class="btn ghost" data-status="waiting">En attente</button>' : ''}<button type="button" class="btn danger" data-status="cancelled">Annuler</button></div>`;
  return `<article class="card order b-${o.status}" data-id="${esc(o.id)}">
    <div class="head"><div><h2>${esc(c.fullName)}</h2><p class="muted small">#${esc(o.id.replace('BN-', '').slice(0, 8))} · ${relative(o.createdAt)}</p></div>${pill(o.status)}</div>
    <ul class="list">${o.items.map(i => `<li class="row"><a href="/produit/${encodeURIComponent(i.slug)}" target="_blank" rel="noopener" aria-label="Voir le produit ${esc(i.name)}">${thumb(i.image, i.crop)}</a><div class="grow"><strong>${esc(i.name)}</strong><p class="muted small">${i.size && i.size !== 'Unique' ? 'Taille ' + esc(i.size) + ' · ' : ''}Qté ${i.quantity}</p></div><strong>${money(i.price * i.quantity)}</strong></li>`).join('')}</ul>
    <p>${esc([c.address, c.city].filter(Boolean).join(' '))}</p>
    <div class="head"><p class="muted small">${o.items.reduce((s, i) => s + i.quantity, 0)} article(s) · Livraison ${shipping ? money(shipping) : 'gratuite'}</p><p class="price">${money(o.total)}</p></div>
    ${links ? `<div class="actions"><a class="btn ghost grow" href="${esc(links.tel)}">${esc(c.phone)}</a><a class="btn ghost grow" href="${links.wa}" target="_blank" rel="noopener">WhatsApp</a></div>` : ''}
    <details><summary>Détails de la commande</summary><p class="muted small">Passée le ${new Date(o.createdAt).toLocaleString('fr-FR')}<br>Référence : ${esc(o.id)}</p>${c.notes ? `<p>Note : ${esc(c.notes)}</p>` : ''}</details>
    ${actions}
    ${o.status !== 'delivered' && o.status !== 'cancelled' ? '<p class="muted small">Le stock sera déduit au passage à « Livrée ».</p>' : ''}
    <p class="order-error"></p>
    <button type="button" class="link danger-text" data-delete>Supprimer la commande</button>
  </article>`;
}

async function ordersPage() {
  let {orders} = await api('admin/orders');
  let filter = 'all';
  main().innerHTML = heading('Mes commandes', 'Actualisées toutes les 30 secondes', '<button type="button" class="btn ghost" id="refresh">Actualiser</button>')
    + '<div id="stats"></div><input type="search" id="search" placeholder="Nom, téléphone, ville, référence" aria-label="Rechercher une commande"><div class="chips" id="filters" role="group" aria-label="Filtrer les commandes"></div><p id="error"></p><div class="grid two" id="list"></div>';
  $('#search').value = new URLSearchParams(location.search).get('ref') || '';
  const count = id => orders.filter(o => o.status === id).length;
  const draw = () => {
    const query = $('#search').value.trim().toLowerCase();
    const visible = orders.filter(o => (filter === 'all' || o.status === filter) && (!query || [o.id, o.customer.fullName, o.customer.city, o.customer.address, o.customer.phone, String(o.total)].some(v => String(v || '').toLowerCase().includes(query))));
    $('#stats').innerHTML = stats([['Commandes', orders.length], ['Nouvelles', count('pending')], ['En livraison', count('shipped')], ['Encaissé (livrées)', money(orders.filter(o => o.status === 'delivered').reduce((s, o) => s + o.total, 0))]]);
    $('#filters').innerHTML = [['all', 'Toutes'], ...Object.entries(STATUS).map(([id, s]) => [id, s.label])].map(([id, label]) => `<button type="button" data-filter="${id}" aria-pressed="${id === filter}">${label} (${id === 'all' ? orders.length : count(id)})</button>`).join('');
    $('#list').innerHTML = visible.length ? visible.map(orderCard).join('') : empty(orders.length ? 'Aucune commande ne correspond.' : 'Aucune commande pour le moment.');
  };
  const refresh = async () => { ({orders} = await api('admin/orders')); draw(); };
  draw();
  $('#search').oninput = draw;
  // Pas de rafraîchissement automatique pendant qu'une fiche est dépliée.
  setInterval(() => { if (!document.hidden && !$('#list details[open]')) refresh().catch(() => {}); }, 30_000);
  let busy = false;
  main().onclick = async e => {
    const b = e.target.closest('button');
    if (!b || busy) return;
    if (b.id === 'refresh') return refresh().catch(err => { $('#error').innerHTML = alertBox(err.message); });
    if (b.dataset.filter) { filter = b.dataset.filter; draw(); return; }
    const card = b.closest('[data-id]');
    if (!card) return;
    const order = orders.find(o => o.id === card.dataset.id), url = 'admin/orders/' + encodeURIComponent(order.id), name = order.customer.fullName;
    try {
      if (b.hasAttribute('data-delete')) {
        if (!confirm(`Supprimer définitivement la commande de ${name} ? Elle disparaîtra des statistiques. Le stock restera inchangé.`)) return;
        busy = true;
        await api(url, 'DELETE', {status: order.status});
      } else {
        const next = b.dataset.status;
        if (!next || next === order.status) return;
        if (next === 'cancelled' && !confirm(`Annuler la commande de ${name} ?`)) return;
        // Revenir en arrière est presque toujours une erreur de clic : on demande.
        const step = FLOW.indexOf(order.status);
        if (step >= 0 && next !== 'cancelled' && FLOW.indexOf(next) < step && !confirm(`Revenir au statut « ${STATUS[next].label} » ?`)) return;
        busy = true;
        await api(url, 'PATCH', {status: next});
      }
      await refresh();
    } catch (err) {
      $('.order-error', card).innerHTML = alertBox(err.message);
    } finally { busy = false; }
  };
}

/* ---------- Clients et messages ---------- */

async function clientsPage() {
  let {clients} = await api('admin/clients');
  main().innerHTML = heading('Mes clients', '<span id="count"></span>') + '<input type="search" id="search" placeholder="Nom, téléphone ou ville" aria-label="Rechercher un client"><p id="error"></p><div class="grid" id="list"></div>';
  const draw = () => {
    const query = $('#search').value.trim().toLowerCase();
    const list = clients.filter(c => [c.name, c.phone, c.city].join(' ').toLowerCase().includes(query));
    $('#count').textContent = clients.length + ' client(s)';
    $('#list').innerHTML = list.length ? list.map(c => {
      const links = phoneLinks(c.phone);
      return `<article class="card"><div class="row"><span class="avatar">${esc((c.name || '?').charAt(0).toUpperCase())}</span><div><h2>${esc(c.name || 'Sans nom')}</h2><p class="muted small">Dernière commande le ${new Date(c.last).toLocaleDateString('fr-FR')}</p></div></div><p class="muted">${esc(c.phone)}<br>${esc(c.city)}</p><div class="head total"><span>${c.orders} commande(s)</span><strong>${money(c.total)}</strong></div>${links ? `<div class="actions"><a class="btn ghost grow" href="${esc(links.tel)}">Appeler</a><a class="btn ghost grow" href="${links.wa}" target="_blank" rel="noopener">WhatsApp</a></div>` : ''}<button type="button" class="link danger-text" data-remove="${esc(c.id)}">Supprimer le client</button></article>`;
    }).join('') : empty(clients.length ? 'Aucun client trouvé.' : 'Aucun client pour le moment : ils apparaissent dès la première commande.');
  };
  draw();
  $('#search').oninput = draw;
  $('#list').onclick = async e => {
    const key = e.target.closest('button')?.dataset.remove;
    if (!key) return;
    const client = clients.find(c => c.id === key);
    if (!confirm(`Supprimer ${client.name} de la liste ? Les commandes sont conservées. Une nouvelle commande fera réapparaître le client.`)) return;
    try { await api('admin/clients', 'DELETE', {key}); clients = clients.filter(c => c !== client); draw(); }
    catch (err) { $('#error').innerHTML = alertBox(err.message); }
  };
}

async function messagesPage() {
  const {messages} = await api('admin/messages');
  main().innerHTML = heading('Messages', messages.length + ' message(s) du formulaire de contact')
    + (messages.length ? `<div class="grid two">${messages.map(m => `<article class="card"><h2>${esc(m.name)}</h2><p class="muted small">${new Date(m.createdAt).toLocaleString('fr-FR')}</p><p class="message">${esc(m.message)}</p><a class="btn ghost block" href="mailto:${esc(encodeURIComponent(m.email).replace('%40', '@'))}">${esc(m.email)}</a></article>`).join('')}</div>` : empty('Aucun message pour le moment.'));
}

/* ---------- Réglages ---------- */

async function settingsPage() {
  const {notifications} = await api('admin/preferences');
  const link = (href, label) => `<a class="line" href="${href}"><span>${label}</span><span>›</span></a>`;
  main().innerHTML = heading('Réglages', 'BENORE LUXURY · Administration')
    + `<div class="stats three"><a class="card stat" href="/admin/orders"><strong>Commandes</strong></a><a class="card stat" href="/admin/products"><strong>Produits</strong></a><a class="card stat" href="/"><strong>Boutique</strong></a></div>
    <section class="card">${link('/admin', 'Tableau de bord')}${link('/admin/messages', 'Messages reçus')}</section>
    <section class="card"><h2>Nouvelles commandes</h2><p class="muted small">Recevez une alerte sur cet appareil, même quand la boutique est fermée.</p><button type="button" class="btn block" id="enable">Activer les notifications</button><label class="line"><span>Envoyer les notifications</span><input type="checkbox" id="notify" ${notifications ? 'checked' : ''}></label><p id="status" role="status"></p></section>
    <section class="card"><label class="line"><span>Thème sombre</span><input type="checkbox" id="theme" ${document.documentElement.dataset.theme === 'dark' ? 'checked' : ''}></label></section>
    ${installButton()}<button type="button" class="btn danger block" data-logout>Déconnexion</button>`;
  $('#theme').onchange = e => setTheme(e.target.checked ? 'dark' : 'light');
  $('#notify').onchange = async e => {
    try { await api('admin/preferences', 'POST', {notifications: e.target.checked}); $('#status').textContent = e.target.checked ? 'Notifications activées.' : 'Notifications coupées.'; }
    catch (err) { $('#status').textContent = err.message; }
  };
  $('#enable').onclick = async () => {
    $('#enable').disabled = true;
    try { await enableNotifications(); $('#notify').checked = true; $('#status').textContent = 'Notifications activées sur cet appareil.'; }
    catch (err) { $('#status').textContent = err.message; }
    $('#enable').disabled = false;
  };
}

/* ---------- Démarrage ---------- */

document.addEventListener('click', e => {
  if (e.target.closest('[data-install]')) install();
  if (e.target.closest('[data-logout]')) logout();
});

const PAGES = {
  '/admin': ['Tableau de bord', '/admin', dashboardPage],
  '/admin/products': ['Produits', '/admin/products', productsPage],
  '/admin/products/new': ['Nouveau produit', '/admin/products', () => productFormPage(null)],
  '/admin/products/edit': ['Édition produit', '/admin/products', () => productFormPage(new URLSearchParams(location.search).get('slug') || ' ')],
  '/admin/orders': ['Commandes', '/admin/orders', ordersPage],
  '/admin/clients': ['Liste des clients', '/admin/clients', clientsPage],
  '/admin/messages': ['Messages', '', messagesPage],
  '/admin/settings': ['Réglages', '/admin/settings', settingsPage]
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

try {
  const {admin} = await api('auth/me');
  if (!admin) loginPage();
  else {
    const [title, active, render] = PAGES[path] || PAGES['/admin'];
    document.title = title + ' — BENORE Admin';
    shell(title, active);
    await render();
    syncNotifications().then(ready => { pushReady = ready; }).catch(() => {});
    watchOrders();
  }
} catch (error) {
  if (!$('#login')) (main() || app).innerHTML = alertBox(error.message);
}
