# BENORE LUXURY — projet boutique
Prototype autonome en HTML, CSS et JavaScript ES Modules, avec serveur Node.js 20+ sans dépendance externe. Démarrage dans VS Code :
```sh
npm start
```
Ouvrir http://127.0.0.1:3000 . Aucun npm install nécessaire.

## Pages
Accueil /, collection /collection, dix fiches /produit/:id, panier /panier, commande /commande, confirmation /confirmation, La Maison /maison, contact /contact, FAQ /faq, livraison et retours /livraison, confidentialité /confidentialite, conditions /conditions, administration /admin.

## Administration
Définir une clé personnelle de 12 caractères minimum AVANT démarrage.
PowerShell : `$env:ADMIN_TOKEN = "votre-cle-longue-et-unique"; npm start`
Linux/Mac : `ADMIN_TOKEN="votre-cle-longue-et-unique" npm start`
Ouvrir /admin et saisir la clé. Les commandes et messages de test sont enregistrés dans data/*.json. Les montants sont validés et recalculés par le serveur. Les données ne sont pas incluses dans l'archive.

## Personnaliser
- public/products.js : catalogue, prix, couleurs, cadres de l'image fournie, frais de livraison.
- public/style.css : identité visuelle, responsive.
- public/app.js : pages et interactions.
- public/assets/collection-reference.webp : photo fournie, utilisée directement et recadrée dans le navigateur pour chaque fiche.
- public/assets/hero-illustration.png : image d'ambiance générée, bijou différent de la référence réelle ; remplacer avant lancement si fidélité requise.
- Hero vidéo : déposer hero.webm dans public/assets, puis insérer dans la section .hero de home() un élément <video autoplay muted loop playsinline preload="metadata" poster="/assets/hero-illustration.png"><source src="/assets/hero.webm" type="video/webm"></video>. Prévoir un poster mobile, respecter prefers-reduced-motion, et optimiser la vidéo.

## État / avant la vente
Le site est volontairement une démonstration : aucun paiement réel ni envoi, stock non vérifié, pas d'e-mail ni WhatsApp, pas de compte client. Le catalogue, prix, frais, mentions et conditions sont à valider. Confirmer l'autorisation d'utiliser le nom BENORE LUXURY et l'image fournie avant publication. Les pages juridiques sont des emplacements, pas des textes juridiques définitifs.
Le serveur local stocke les commandes et messages en JSON et n'est pas destiné à un déploiement public sans base de données, authentification professionnelle, HTTPS, limites de requêtes, sauvegardes, politique de données, gestion des stocks et des commandes. Utiliser des coordonnées fictives.
Tests : npm test.
