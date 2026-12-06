const express = require('express');
const path = require('path');
const { openDb } = require('./db');
const { normalizePhone, hashPin, verifyPin, token, parseAmount } = require('./util');
const wa = require('./services/whatsapp');
const mm = require('./services/mobilemoney');

const FREE_CUSTOMER_LIMIT = Number(process.env.FREE_CUSTOMER_LIMIT || 20);
const REMINDER_INTERVAL_DAYS = Number(process.env.REMINDER_INTERVAL_DAYS || 7);

function createApp({ dbFile } = {}) {
  const db = openDb(dbFile);
  const app = express();
  app.set('trust proxy', true); // derrière l'hébergeur (Railway, Render…), pour des liens en https
  app.locals.db = db;
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const baseUrl = (req) => process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
  const balanceSql = `COALESCE((SELECT SUM(CASE WHEN type='credit' THEN amount ELSE -amount END)
                       FROM transactions t WHERE t.customer_id = c.id), 0)`;
  const getCustomer = (merchantId, id) =>
    db.prepare(`SELECT c.*, ${balanceSql} AS balance FROM customers c WHERE c.id = ? AND c.merchant_id = ?`)
      .get(id, merchantId);

  // ---------- Authentification (téléphone + PIN) ----------
  const auth = (req, res, next) => {
    const h = req.get('authorization') || '';
    const t = h.startsWith('Bearer ') ? h.slice(7) : null;
    const row = t && db.prepare(`SELECT m.* FROM sessions s JOIN merchants m ON m.id = s.merchant_id WHERE s.token = ?`).get(t);
    if (!row) return res.status(401).json({ erreur: 'Veuillez vous connecter.' });
    req.merchant = row; req.sessionToken = t; next();
  };
  const publicMerchant = (m) => ({
    id: m.id, shop_name: m.shop_name, owner_name: m.owner_name, phone: m.phone, plan: m.plan,
    wave_number: m.wave_number, om_number: m.om_number, auto_reminders: !!m.auto_reminders,
    free_limit: FREE_CUSTOMER_LIMIT,
  });
  const newSession = (merchantId) => {
    const t = token();
    db.prepare('INSERT INTO sessions (token, merchant_id) VALUES (?, ?)').run(t, merchantId);
    return t;
  };

  // Limitation simple des essais de PIN (5 essais / 15 min par numéro).
  const attempts = new Map();
  const tooMany = (phone) => {
    const now = Date.now(); const a = (attempts.get(phone) || []).filter((x) => now - x < 15 * 60e3);
    attempts.set(phone, a); return a.length >= 5;
  };

  app.post('/api/inscription', (req, res) => {
    const { shop_name, owner_name, phone, pin } = req.body || {};
    const p = normalizePhone(phone);
    if (!shop_name || !String(shop_name).trim()) return res.status(400).json({ erreur: 'Indiquez le nom de la boutique.' });
    if (!p) return res.status(400).json({ erreur: 'Numéro de téléphone invalide.' });
    if (!/^\d{4}$/.test(String(pin || ''))) return res.status(400).json({ erreur: 'Le code PIN doit avoir 4 chiffres.' });
    if (db.prepare('SELECT 1 FROM merchants WHERE phone = ?').get(p)) return res.status(409).json({ erreur: 'Ce numéro a déjà un compte. Connectez-vous.' });
    const info = db.prepare('INSERT INTO merchants (shop_name, owner_name, phone, pin_hash) VALUES (?, ?, ?, ?)')
      .run(String(shop_name).trim(), owner_name ? String(owner_name).trim() : null, p, hashPin(pin));
    const m = db.prepare('SELECT * FROM merchants WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ token: newSession(m.id), commercant: publicMerchant(m) });
  });

  app.post('/api/connexion', (req, res) => {
    const p = normalizePhone(req.body?.phone);
    if (!p) return res.status(400).json({ erreur: 'Numéro de téléphone invalide.' });
    if (tooMany(p)) return res.status(429).json({ erreur: 'Trop d\'essais. Réessayez dans 15 minutes.' });
    const m = db.prepare('SELECT * FROM merchants WHERE phone = ?').get(p);
    if (!m || !verifyPin(req.body?.pin || '', m.pin_hash)) {
      attempts.get(p).push(Date.now());
      return res.status(401).json({ erreur: 'Numéro ou code PIN incorrect.' });
    }
    attempts.delete(p);
    res.json({ token: newSession(m.id), commercant: publicMerchant(m) });
  });

  app.post('/api/deconnexion', auth, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
    res.json({ ok: true });
  });

  app.get('/api/moi', auth, (req, res) => res.json({ commercant: publicMerchant(req.merchant) }));

  app.patch('/api/moi', auth, (req, res) => {
    const m = req.merchant; const b = req.body || {};
    const shop = b.shop_name !== undefined ? String(b.shop_name).trim() || m.shop_name : m.shop_name;
    const wave = b.wave_number !== undefined ? normalizePhone(b.wave_number) : m.wave_number;
    const om = b.om_number !== undefined ? normalizePhone(b.om_number) : m.om_number;
    const auto = b.auto_reminders !== undefined ? (b.auto_reminders ? 1 : 0) : m.auto_reminders;
    db.prepare('UPDATE merchants SET shop_name=?, wave_number=?, om_number=?, auto_reminders=? WHERE id=?').run(shop, wave, om, auto, m.id);
    res.json({ commercant: publicMerchant(db.prepare('SELECT * FROM merchants WHERE id = ?').get(m.id)) });
  });

  // ---------- Clients ----------
  app.get('/api/clients', auth, (req, res) => {
    const q = `%${String(req.query.q || '').trim()}%`;
    const rows = db.prepare(`SELECT c.id, c.name, c.phone, c.created_at, ${balanceSql} AS balance,
        (SELECT MAX(created_at) FROM transactions t WHERE t.customer_id = c.id) AS last_activity
      FROM customers c WHERE c.merchant_id = ? AND c.archived = 0 AND (c.name LIKE ? OR IFNULL(c.phone,'') LIKE ?)
      ORDER BY balance DESC, c.name COLLATE NOCASE`).all(req.merchant.id, q, q);
    res.json({ clients: rows });
  });

  app.post('/api/clients', auth, (req, res) => {
    const { name, phone } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ erreur: 'Indiquez le nom du client.' });
    const p = phone ? normalizePhone(phone) : null;
    if (phone && !p) return res.status(400).json({ erreur: 'Numéro de téléphone invalide.' });
    if (req.merchant.plan === 'gratuit') {
      const n = db.prepare('SELECT COUNT(*) n FROM customers WHERE merchant_id = ? AND archived = 0').get(req.merchant.id).n;
      if (n >= FREE_CUSTOMER_LIMIT) return res.status(402).json({ erreur: `La formule gratuite est limitée à ${FREE_CUSTOMER_LIMIT} clients. Passez à la formule Pro pour en ajouter.` });
    }
    const info = db.prepare('INSERT INTO customers (merchant_id, name, phone, pay_token) VALUES (?, ?, ?, ?)')
      .run(req.merchant.id, String(name).trim(), p, token(12));
    res.status(201).json({ client: getCustomer(req.merchant.id, info.lastInsertRowid) });
  });

  app.get('/api/clients/:id', auth, (req, res) => {
    const c = getCustomer(req.merchant.id, req.params.id);
    if (!c) return res.status(404).json({ erreur: 'Client introuvable.' });
    const ops = db.prepare('SELECT * FROM transactions WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 200').all(c.id);
    const rem = db.prepare('SELECT * FROM reminders WHERE customer_id = ? ORDER BY id DESC LIMIT 20').all(c.id);
    res.json({ client: c, operations: ops, relances: rem, lien_paiement: `${baseUrl(req)}/payer.html?t=${c.pay_token}` });
  });

  app.patch('/api/clients/:id', auth, (req, res) => {
    const c = getCustomer(req.merchant.id, req.params.id);
    if (!c) return res.status(404).json({ erreur: 'Client introuvable.' });
    const b = req.body || {};
    const name = b.name !== undefined ? String(b.name).trim() || c.name : c.name;
    let phone = c.phone;
    if (b.phone !== undefined) { phone = b.phone ? normalizePhone(b.phone) : null; if (b.phone && !phone) return res.status(400).json({ erreur: 'Numéro de téléphone invalide.' }); }
    const archived = b.archived !== undefined ? (b.archived ? 1 : 0) : c.archived;
    db.prepare('UPDATE customers SET name=?, phone=?, archived=? WHERE id=?').run(name, phone, archived, c.id);
    res.json({ client: getCustomer(req.merchant.id, c.id) });
  });

  // ---------- Opérations : crédit / paiement ----------
  app.post('/api/clients/:id/operations', auth, (req, res) => {
    const c = getCustomer(req.merchant.id, req.params.id);
    if (!c) return res.status(404).json({ erreur: 'Client introuvable.' });
    const { type, method, note } = req.body || {};
    const amount = parseAmount(req.body?.amount);
    if (!['credit', 'paiement'].includes(type)) return res.status(400).json({ erreur: 'Type d\'opération inconnu.' });
    if (!amount) return res.status(400).json({ erreur: 'Montant invalide.' });
    const meth = type === 'paiement' ? (['especes', ...Object.keys(mm.PROVIDERS)].includes(method) ? method : 'especes') : null;
    db.prepare('INSERT INTO transactions (merchant_id, customer_id, type, amount, method, note) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.merchant.id, c.id, type, amount, meth, note ? String(note).slice(0, 200) : null);
    res.status(201).json({ client: getCustomer(req.merchant.id, c.id) });
  });

  // Annuler une opération saisie par erreur (dans les 24 h).
  app.delete('/api/operations/:id', auth, (req, res) => {
    const op = db.prepare(`SELECT * FROM transactions WHERE id = ? AND merchant_id = ?`).get(req.params.id, req.merchant.id);
    if (!op) return res.status(404).json({ erreur: 'Opération introuvable.' });
    const recent = db.prepare(`SELECT datetime(?, '+1 day') > datetime('now') AS ok`).get(op.created_at).ok;
    if (!recent) return res.status(400).json({ erreur: 'On ne peut annuler qu\'une opération de moins de 24 h.' });
    db.prepare('DELETE FROM transactions WHERE id = ?').run(op.id);
    res.json({ client: getCustomer(req.merchant.id, op.customer_id) });
  });

  // ---------- Relances WhatsApp ----------
  const reminderFor = (m, c, req) => wa.buildReminderMessage({
    shopName: m.shop_name, customerName: c.name, balance: c.balance,
    payUrl: `${process.env.PUBLIC_URL || (req ? baseUrl(req) : 'http://localhost:3000')}/payer.html?t=${c.pay_token}`,
  });

  app.post('/api/clients/:id/relance', auth, async (req, res) => {
    const c = getCustomer(req.merchant.id, req.params.id);
    if (!c) return res.status(404).json({ erreur: 'Client introuvable.' });
    if (c.balance <= 0) return res.status(400).json({ erreur: 'Ce client ne doit rien.' });
    const message = reminderFor(req.merchant, c, req);
    const mode = req.body?.mode === 'auto' ? 'auto' : 'lien';
    let status = 'ouvert';
    if (mode === 'auto') {
      if (!c.phone) return res.status(400).json({ erreur: 'Ajoutez le numéro du client pour l\'envoi automatique.' });
      status = (await wa.sendAutomatic({ phone: c.phone, message })).status;
    }
    db.prepare('INSERT INTO reminders (merchant_id, customer_id, channel, message, status) VALUES (?, ?, ?, ?, ?)')
      .run(req.merchant.id, c.id, mode === 'auto' ? 'whatsapp_auto' : 'whatsapp_lien', message, status);
    res.json({ message, statut: status, lien_whatsapp: wa.buildWaLink(c.phone, message) });
  });

  // Tâche planifiée : relance automatique des clients qui doivent de l'argent et n'ont pas
  // été relancés depuis REMINDER_INTERVAL_DAYS jours. Appelée par un cron externe.
  async function runAutoReminders() {
    const due = db.prepare(`SELECT c.*, ${balanceSql} AS balance FROM customers c
      JOIN merchants m ON m.id = c.merchant_id
      WHERE m.auto_reminders = 1 AND c.archived = 0 AND c.phone IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM reminders r WHERE r.customer_id = c.id AND r.created_at > datetime('now', ?))`)
      .all(`-${REMINDER_INTERVAL_DAYS} days`).filter((c) => c.balance > 0);
    let sent = 0;
    for (const c of due) {
      const m = db.prepare('SELECT * FROM merchants WHERE id = ?').get(c.merchant_id);
      const message = reminderFor(m, c);
      const { status } = await wa.sendAutomatic({ phone: c.phone, message });
      db.prepare('INSERT INTO reminders (merchant_id, customer_id, channel, message, status) VALUES (?, ?, ?, ?, ?)')
        .run(m.id, c.id, 'whatsapp_auto', message, status);
      sent++;
    }
    return sent;
  }
  app.locals.runAutoReminders = runAutoReminders;
  app.post('/api/taches/relances', async (req, res) => {
    if (!process.env.CRON_SECRET || req.get('x-cron-secret') !== process.env.CRON_SECRET) return res.status(403).json({ erreur: 'Interdit' });
    res.json({ envoyees: await runAutoReminders() });
  });

  // ---------- Tableau de bord ----------
  app.get('/api/tableau-de-bord', auth, (req, res) => {
    const id = req.merchant.id;
    const balances = db.prepare(`SELECT c.id, c.name, ${balanceSql} AS balance FROM customers c WHERE c.merchant_id = ? AND c.archived = 0`).all(id);
    const debtors = balances.filter((b) => b.balance > 0).sort((a, b) => b.balance - a.balance);
    const month = db.prepare(`SELECT
        COALESCE(SUM(CASE WHEN type='paiement' THEN amount END),0) AS encaisse,
        COALESCE(SUM(CASE WHEN type='credit' THEN amount END),0) AS credits
      FROM transactions WHERE merchant_id = ? AND created_at >= datetime('now','start of month')`).get(id);
    const reminders = db.prepare(`SELECT COUNT(*) n FROM reminders WHERE merchant_id = ? AND created_at >= datetime('now','start of month')`).get(id).n;
    res.json({
      total_du: debtors.reduce((s, d) => s + d.balance, 0),
      nb_debiteurs: debtors.length,
      nb_clients: balances.length,
      top_debiteurs: debtors.slice(0, 5),
      mois: { ...month, relances: reminders },
    });
  });

  // ---------- Page de paiement publique (client du commerçant) ----------
  const byPayToken = (t) => db.prepare(`SELECT c.*, ${balanceSql} AS balance, m.shop_name FROM customers c JOIN merchants m ON m.id = c.merchant_id WHERE c.pay_token = ?`).get(t);

  app.get('/api/payer/:token', (req, res) => {
    const c = byPayToken(req.params.token);
    if (!c) return res.status(404).json({ erreur: 'Lien de paiement invalide.' });
    res.json({ boutique: c.shop_name, client: c.name, solde: Math.max(0, c.balance), fournisseurs: mm.PROVIDERS, simulation: mm.isSimulated() });
  });

  app.post('/api/payer/:token', async (req, res) => {
    const c = byPayToken(req.params.token);
    if (!c) return res.status(404).json({ erreur: 'Lien de paiement invalide.' });
    const provider = req.body?.provider; const amount = parseAmount(req.body?.amount);
    if (!mm.PROVIDERS[provider]) return res.status(400).json({ erreur: 'Choisissez un moyen de paiement.' });
    if (!amount || amount > c.balance) return res.status(400).json({ erreur: 'Montant invalide.' });
    const co = await mm.createCheckout({ provider, amount, payToken: c.pay_token });
    db.prepare('INSERT INTO payments (merchant_id, customer_id, provider, amount, reference) VALUES (?, ?, ?, ?, ?)')
      .run(c.merchant_id, c.id, provider, amount, co.reference);
    res.status(201).json({ reference: co.reference, url: co.checkoutUrl, simulation: !!co.simulated });
  });

  // Confirmation d'un paiement : appelée par le webhook du fournisseur (ou par la page en mode simulation).
  function confirmPayment(reference) {
    const p = db.prepare('SELECT * FROM payments WHERE reference = ?').get(reference);
    if (!p) return null;
    if (p.status === 'en_attente') {
      db.transaction(() => {
        db.prepare(`UPDATE payments SET status = 'reussi' WHERE id = ?`).run(p.id);
        db.prepare('INSERT INTO transactions (merchant_id, customer_id, type, amount, method, note) VALUES (?, ?, ?, ?, ?, ?)')
          .run(p.merchant_id, p.customer_id, 'paiement', p.amount, p.provider, `Paiement en ligne ${p.reference}`);
      })();
    }
    return db.prepare('SELECT * FROM payments WHERE id = ?').get(p.id);
  }
  app.post('/api/payer/:token/simuler/:reference', (req, res) => {
    if (!mm.isSimulated()) return res.status(403).json({ erreur: 'Simulation désactivée.' });
    const c = byPayToken(req.params.token);
    const p = c && db.prepare('SELECT * FROM payments WHERE reference = ? AND customer_id = ?').get(req.params.reference, c.id);
    if (!p) return res.status(404).json({ erreur: 'Paiement introuvable.' });
    res.json({ paiement: confirmPayment(p.reference) });
  });
  app.post('/api/webhooks/paiement', (req, res) => {
    // À sécuriser avec la signature du fournisseur avant la mise en production.
    if (!process.env.PAYMENT_WEBHOOK_SECRET || req.get('x-webhook-secret') !== process.env.PAYMENT_WEBHOOK_SECRET) return res.status(403).end();
    const p = req.body?.status === 'success' ? confirmPayment(req.body?.reference) : null;
    res.json({ ok: !!p });
  });

  app.use('/api', (req, res) => res.status(404).json({ erreur: 'Introuvable' }));
  return app;
}

module.exports = { createApp };
