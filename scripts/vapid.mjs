// Génère les clés des notifications push. À exécuter une fois ; gardez la clé privée secrète.
const {publicKey,privateKey}=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const raw=new Uint8Array(await crypto.subtle.exportKey('raw',publicKey));
console.log('VAPID_PUBLIC_KEY='+Buffer.from(raw).toString('base64url'));
console.log('VAPID_PRIVATE_JWK='+JSON.stringify(await crypto.subtle.exportKey('jwk',privateKey)));
