import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// Base jetable : les tests ne touchent jamais au dossier data/.
process.env.DATA_DIR=join(tmpdir(),'benore-order-test-'+process.pid);
import {validateOrder,createServer} from '../server.mjs';
const sample={name:'Test Client',phone:'0600000000',city:'Casablanca',address:'Adresse fictive',items:[{id:'emerald',quantity:2}]};
test('total calculé côté serveur',()=>assert.equal(validateOrder({...sample,total:1}).total,523));
test('quantité invalide',()=>assert.throws(()=>validateOrder({...sample,items:[{id:'emerald',quantity:-1}]})));
test('article inconnu',()=>assert.throws(()=>validateOrder({...sample,items:[{id:'fake',quantity:1}]})));
test('article en double',()=>assert.throws(()=>validateOrder({...sample,items:[...sample.items,...sample.items]})));
test('pages et API accessibles; admin protégé',async()=>{const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));try{const base='http://127.0.0.1:'+server.address().port;for(const p of ['/','/collection','/produit/emerald','/panier','/commande','/contact','/style.css','/products.js','/manifest.webmanifest','/sw.js','/assets/icons/icon-192.png','/assets/collection-reference.webp'])assert.equal((await fetch(base+p)).status,200);assert.equal((await fetch(base+'/api/admin')).status,401);assert.equal((await fetch(base+'/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,400)}finally{await new Promise(r=>server.close(r))}});
