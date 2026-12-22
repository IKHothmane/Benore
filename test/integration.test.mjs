import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('commande, message, et lecture admin persistante',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'benore-test-'));process.env.DATA_DIR=dir;process.env.ADMIN_TOKEN='test-only-admin-token';const {createServer}=await import('../server.mjs');
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const post=(p,data)=>fetch(url+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 try{
 const res=await post('/api/orders',{name:'Client Test',phone:'0600000000',city:'Casablanca',address:'Adresse fictive',items:[{id:'emerald',quantity:2}],total:1});assert.equal(res.status,201);const order=await res.json();assert.equal(order.total,523);
 assert.equal((await post('/api/contact',{name:'Client Test',email:'example@example.com',message:'Message fictif'})).status,201);
 const admin=await fetch(url+'/api/admin',{headers:{Authorization:'Bearer test-only-admin-token'}});assert.equal(admin.status,200);const data=await admin.json();assert.equal(data.orders[0].id,order.id);assert.equal(data.messages.length,1);
 }finally{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true})}
});
