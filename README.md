# BENORE LUXURY — projet boutique
Prototype autonome en HTML, CSS et JavaScript ES Modules, avec serveur Node.js 22.13+ sans dépendance externe. Démarrage dans VS Code :
```sh
npm start
```
Ouvrir http://127.0.0.1:3000 . Aucun npm install nécessaire.

## Pages
Accueil /, collection /collection, dix fiches /produit/:id, panier /panier, commande /commande, confirmation /confirmation, La Maison /maison, contact /contact, FAQ /faq, livraison et retours /livraison, confidentialité /confidentialite, conditions /conditions, administration /admin (voir ci-dessous).

## Administration
Page `/admin` : tableau de bord, produits (photos, stock par taille, visibilité), commandes (statuts, WhatsApp, suppression), clients, messages, réglages (notifications, thème, application installable). Le mot de passe est la valeur de `ADMIN_TOKEN` (12 caractères minimum), à définir avant le démarrage.
PowerShell : `$env:ADMIN_TOKEN = "votre-cle-longue-et-unique"; npm start`
Linux/Mac : `ADMIN_TOKEN="votre-cle-longue-et-unique" npm start`

Le stock est déduit quand une commande passe à « Livrée » et rendu si elle quitte ce statut. Les produits de départ ont chacun 10 en stock : ajustez-les dans l'admin.

Données : en local dans `data/benore.sqlite` (Node 22.13+), en ligne dans la base D1. Les tables manquantes sont créées automatiquement à la première requête. `public/products.js` ne sert plus qu'à remplir le catalogue la première fois (les prix se modifient ensuite dans l'admin).

### Notifications push (facultatif)
`node scripts/vapid.mjs` génère `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_JWK`. Ajoutez-les comme secrets du Worker (ou variables d'environnement en local). Sans elles, les alertes ne fonctionnent que lorsque l'admin est ouvert.

## Personnaliser
- public/products.js : catalogue initial, frais de livraison, numéro WhatsApp.
- public/style.css : identité visuelle, responsive.
- public/app.js : pages et interactions.
- public/assets/collection-reference.webp : photo fournie, utilisée directement et recadrée dans le navigateur pour chaque fiche.
- public/assets/hero-illustration.png : image d'ambiance générée, bijou différent de la référence réelle ; remplacer avant lancement si fidélité requise.
- Hero vidéo : déposer hero.webm dans public/assets, puis insérer dans la section .hero de home() un élément <video autoplay muted loop playsinline preload="metadata" poster="/assets/hero-illustration.png"><source src="/assets/hero.webm" type="video/webm"></video>. Prévoir un poster mobile, respecter prefers-reduced-motion, et optimiser la vidéo.

## État / avant la vente
Le site est volontairement une démonstration : aucun paiement réel ni envoi, stock à renseigner dans l'admin, pas d'e-mail ni WhatsApp, pas de compte client. Le catalogue, prix, frais, mentions et conditions sont à valider. Confirmer l'autorisation d'utiliser le nom BENORE LUXURY et l'image fournie avant publication. Les pages juridiques sont des emplacements, pas des textes juridiques définitifs.
Le serveur local n'est pas destiné à un déploiement public sans base de données, authentification professionnelle, HTTPS, limites de requêtes, sauvegardes, politique de données, gestion des stocks et des commandes. Utiliser des coordonnées fictives.
Tests : npm test.
