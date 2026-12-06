# Ardoise digitale

Le cahier de crédit des commerçants, sur le téléphone. Le commerçant note ce que ses clients prennent à crédit et ce qu'ils remboursent, relance les retardataires sur WhatsApp en un clic, et ses clients paient par Wave, Orange Money, MTN ou Moov depuis un lien.

Application web mobile-first, en français, installable sur l'écran d'accueil (PWA).

## Fonctionnalités (MVP)

- Compte commerçant avec numéro de téléphone + code PIN à 4 chiffres (pas d'e-mail).
- Fiches clients avec solde calculé, recherche, archivage.
- Ventes à crédit et remboursements (espèces, Wave, Orange Money, MTN, Moov), montants rapides, notes, annulation sous 24 h.
- Tableau de bord : total à récupérer, plus gros débiteurs, encaissé et crédits du mois.
- Relance WhatsApp en un clic : WhatsApp s'ouvre avec le message prêt et le lien de paiement.
- Relances automatiques hebdomadaires (option dans les réglages).
- Page de paiement publique pour le client du commerçant (pas de compte à créer).
- Formule gratuite limitée à 20 clients (`FREE_CUSTOMER_LIMIT`).

## Ce qui est simulé (à brancher avec vos comptes)

| Module | Fichier | Pour passer en réel |
|---|---|---|
| Envoi WhatsApp automatique | `src/services/whatsapp.js` | Compte WhatsApp Business (Meta Cloud API) : `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, et un modèle de message approuvé par Meta. |
| Paiement mobile money | `src/services/mobilemoney.js` | Compte chez un agrégateur (CinetPay, PayDunya, FedaPay…) ou Wave Business : `PAYMENT_API_KEY`, `PAYMENT_WEBHOOK_SECRET`, puis compléter `createCheckout()` et le webhook `/api/webhooks/paiement`. |

La relance « un clic » (lien wa.me) fonctionne déjà sans aucun compte.

## Lancer en local

```bash
npm install
npm start          # http://localhost:3000
npm test
```

Copiez `.env.example` en `.env` et remplissez les valeurs utiles (ou passez-les en variables d'environnement).

## Déployer

N'importe quel hébergeur Node.js avec un disque persistant (VPS, Render, Railway, Fly.io). Un `Dockerfile` est fourni ; montez le dossier `/app/data` sur un volume pour garder la base SQLite. Pensez à définir `PUBLIC_URL` pour que les liens de paiement pointent vers la bonne adresse.

## Architecture

- `src/app.js` : API Express (auth, clients, opérations, relances, tableau de bord, paiement public).
- `src/db.js` : schéma SQLite (better-sqlite3).
- `src/services/` : WhatsApp et mobile money (interfaces simulées).
- `public/index.html`, `public/app.js` : application du commerçant.
- `public/payer.html` : page de paiement du client.

## Suite prévue

Saisie vocale, formule Pro payante, stock et caisse, puis micro-crédit avec un partenaire agréé grâce à l'historique des ventes.
