import {handleApi} from './api.js';

export default {async fetch(req, env, context) {
  const path = new URL(req.url).pathname;
  if (path.startsWith('/api/')) return handleApi(req, env, context);
  if (!['GET', 'HEAD'].includes(req.method)) return Response.json({error: 'Méthode non autorisée.'}, {status: 405});
  let res = await env.ASSETS.fetch(req);
  if (res.status === 404 && !path.split('/').pop().includes('.')) {
    const page = path === '/admin' || path.startsWith('/admin/') ? '/admin' : '/';
    res = await env.ASSETS.fetch(new Request(new URL(page, req.url), req));
  }
  const headers = new Headers(res.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; media-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
  return new Response(res.body, {status: res.status, headers});
}};
