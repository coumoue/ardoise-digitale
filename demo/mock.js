// Démo hors ligne : remplace le serveur par un stockage dans le navigateur.
const DEMO = (() => {
  const KEY = 'ardoise_demo_v1';
  const PROVIDERS = { wave: { label: 'Wave', color: '#1dc4ff' }, orange: { label: 'Orange Money', color: '#ff7900' }, mtn: { label: 'MTN MoMo', color: '#b8860b' }, moov: { label: 'Moov Money', color: '#0066b3' } };
  const LIMIT = 20;
  let mem = null;
  const now = (offsetMin = 0) => new Date(Date.now() + offsetMin * 60e3).toISOString().slice(0, 19).replace('T', ' ');
  const rnd = () => Math.random().toString(36).slice(2, 12);
  const load = () => { if (mem) return mem; try { mem = JSON.parse(localStorage.getItem(KEY)); } catch { mem = null; } return (mem ||= { merchants: [], customers: [], tx: [], reminders: [], payments: [], sessions: {}, seq: 1 }); };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch {} };
  const id = () => load().seq++;
  const normPhone = (v) => { if (!v) return null; let d = String(v).replace(/[^\d+]/g, ''); if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2); else if (d.length <= 10) d = '225' + d; return d.length >= 8 && d.length <= 15 ? d : null; };
  const amt = (v) => { const n = Number(String(v ?? '').replace(/[\s  ]/g, '')); return Number.isInteger(n) && n > 0 && n <= 1e8 ? n : null; };
  const bal = (cid) => load().tx.filter((t) => t.customer_id === cid).reduce((s, t) => s + (t.type === 'credit' ? t.amount : -t.amount), 0);
  const withBal = (c) => ({ ...c, balance: bal(c.id) });
  const pub = (m) => ({ ...m, pin: undefined, free_limit: LIMIT });
  const fcfa = (n) => `${Math.round(n).toLocaleString('fr-FR').replace(/ | /g, ' ')} FCFA`;
  class E extends Error { constructor(s, m) { super(m); this.status = s; } }

  function seed() {
    const db = load();
    if (db.merchants.some((m) => m.phone === '2250700000000')) return;
    const m = { id: id(), shop_name: 'Boutique Chez Awa', owner_name: 'Awa', phone: '2250700000000', pin: '1234', plan: 'gratuit', wave_number: '2250700000000', om_number: null, auto_reminders: false };
    db.merchants.push(m);
    const clients = [['Moussa Traoré', '0102030405', [['credit', 15000, -9000, '2 sacs de riz'], ['paiement', 5000, -4000, null, 'wave']]],
      ['Adjoua Kouassi', '0506070809', [['credit', 8500, -3000, 'Huile et savon']]],
      ['Koffi le tailleur', '0708091011', [['credit', 4000, -12000, null], ['paiement', 4000, -6000, null, 'orange']]],
      ['Fatou Bamba', '0101010101', [['credit', 22000, -20000, 'Ravitaillement maquis'], ['paiement', 7000, -1500, null, 'especes']]]];
    for (const [name, tel, ops] of clients) {
      const c = { id: id(), merchant_id: m.id, name, phone: normPhone(tel), pay_token: rnd(), archived: 0, created_at: now(-30000) };
      db.customers.push(c);
      for (const [type, amount, min, note, method] of ops) db.tx.push({ id: id(), merchant_id: m.id, customer_id: c.id, type, amount, method: method || null, note: note || null, created_at: now(min) });
    }
    save();
  }

  function handle(method, path, body = {}, token) {
    const db = load(); const u = new URL(path, 'http://x'); const p = u.pathname; let mm;
    const me = () => { const m = db.merchants.find((x) => x.id === db.sessions[token]); if (!m) throw new E(401, 'Veuillez vous connecter.'); return m; };
    const cust = (m, cid) => { const c = db.customers.find((x) => x.id === Number(cid) && x.merchant_id === m.id); if (!c) throw new E(404, 'Client introuvable.'); return c; };
    const session = (m) => { const t = rnd() + rnd(); db.sessions[t] = m.id; save(); return { token: t, commercant: pub(m) }; };
    if (method === 'POST' && p === '/api/inscription') {
      const ph = normPhone(body.phone);
      if (!String(body.shop_name || '').trim()) throw new E(400, 'Indiquez le nom de la boutique.');
      if (!ph) throw new E(400, 'Numéro de téléphone invalide.');
      if (!/^\d{4}$/.test(String(body.pin || ''))) throw new E(400, 'Le code PIN doit avoir 4 chiffres.');
      if (db.merchants.some((x) => x.phone === ph)) throw new E(409, 'Ce numéro a déjà un compte. Connectez-vous.');
      const m = { id: id(), shop_name: body.shop_name.trim(), owner_name: body.owner_name || null, phone: ph, pin: String(body.pin), plan: 'gratuit', wave_number: null, om_number: null, auto_reminders: false };
      db.merchants.push(m); return session(m);
    }
    if (method === 'POST' && p === '/api/connexion') {
      const m = db.merchants.find((x) => x.phone === normPhone(body.phone));
      if (!m || m.pin !== String(body.pin)) throw new E(401, 'Numéro ou code PIN incorrect.');
      return session(m);
    }
    if (method === 'POST' && p === '/api/deconnexion') { delete db.sessions[token]; save(); return { ok: true }; }
    if (p === '/api/moi') {
      const m = me();
      if (method === 'PATCH') {
        if (body.shop_name !== undefined) m.shop_name = String(body.shop_name).trim() || m.shop_name;
        if (body.wave_number !== undefined) m.wave_number = normPhone(body.wave_number);
        if (body.om_number !== undefined) m.om_number = normPhone(body.om_number);
        if (body.auto_reminders !== undefined) m.auto_reminders = !!body.auto_reminders;
        save();
      }
      return { commercant: pub(m) };
    }
    if (p === '/api/clients' && method === 'GET') {
      const m = me(); const q = (u.searchParams.get('q') || '').toLowerCase();
      const rows = db.customers.filter((c) => c.merchant_id === m.id && !c.archived && (c.name.toLowerCase().includes(q) || (c.phone || '').includes(q))).map(withBal);
      return { clients: rows.sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name)) };
    }
    if (p === '/api/clients' && method === 'POST') {
      const m = me();
      if (!String(body.name || '').trim()) throw new E(400, 'Indiquez le nom du client.');
      const ph = body.phone ? normPhone(body.phone) : null;
      if (body.phone && !ph) throw new E(400, 'Numéro de téléphone invalide.');
      if (db.customers.filter((c) => c.merchant_id === m.id && !c.archived).length >= LIMIT) throw new E(402, `La formule gratuite est limitée à ${LIMIT} clients. Passez à la formule Pro pour en ajouter.`);
      const c = { id: id(), merchant_id: m.id, name: body.name.trim(), phone: ph, pay_token: rnd(), archived: 0, created_at: now() };
      db.customers.push(c); save(); return { client: withBal(c) };
    }
    if ((mm = p.match(/^\/api\/clients\/(\d+)$/))) {
      const m = me(); const c = cust(m, mm[1]);
      if (method === 'PATCH') {
        if (body.name !== undefined) c.name = String(body.name).trim() || c.name;
        if (body.phone !== undefined) { const ph = body.phone ? normPhone(body.phone) : null; if (body.phone && !ph) throw new E(400, 'Numéro de téléphone invalide.'); c.phone = ph; }
        if (body.archived !== undefined) c.archived = body.archived ? 1 : 0;
        save(); return { client: withBal(c) };
      }
      const ops = db.tx.filter((t) => t.customer_id === c.id).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
      return { client: withBal(c), operations: ops, relances: db.reminders.filter((r) => r.customer_id === c.id), lien_paiement: `payer:${c.pay_token}` };
    }
    if ((mm = p.match(/^\/api\/clients\/(\d+)\/operations$/))) {
      const m = me(); const c = cust(m, mm[1]); const a = amt(body.amount);
      if (!['credit', 'paiement'].includes(body.type)) throw new E(400, 'Type d\'opération inconnu.');
      if (!a) throw new E(400, 'Montant invalide.');
      db.tx.push({ id: id(), merchant_id: m.id, customer_id: c.id, type: body.type, amount: a, method: body.type === 'paiement' ? body.method || 'especes' : null, note: body.note ? String(body.note).slice(0, 200) : null, created_at: now() });
      save(); return { client: withBal(c) };
    }
    if ((mm = p.match(/^\/api\/operations\/(\d+)$/)) && method === 'DELETE') {
      const m = me(); const i = db.tx.findIndex((t) => t.id === Number(mm[1]) && t.merchant_id === m.id);
      if (i < 0) throw new E(404, 'Opération introuvable.');
      if (Date.now() - Date.parse(db.tx[i].created_at.replace(' ', 'T') + 'Z') > 864e5) throw new E(400, 'On ne peut annuler qu\'une opération de moins de 24 h.');
      const [t] = db.tx.splice(i, 1); save(); return { client: withBal(cust(m, t.customer_id)) };
    }
    if ((mm = p.match(/^\/api\/clients\/(\d+)\/relance$/))) {
      const m = me(); const c = withBal(cust(m, mm[1]));
      if (c.balance <= 0) throw new E(400, 'Ce client ne doit rien.');
      const message = [`Bonjour ${c.name},`, `Petit rappel de ${m.shop_name} : il reste ${fcfa(c.balance)} sur votre ardoise.`, `Vous pouvez régler par Wave, Orange Money, MTN ou Moov ici : https://ardoise.app/payer/${c.pay_token}`, 'Merci et bonne journée !', '(envoyé avec Ardoise)'].join('\n');
      db.reminders.push({ id: id(), merchant_id: m.id, customer_id: c.id, channel: 'whatsapp_lien', message, status: 'ouvert', created_at: now() }); save();
      return { message, statut: 'ouvert', lien_whatsapp: `https://wa.me/${c.phone || ''}?text=${encodeURIComponent(message)}`, pay_token: c.pay_token };
    }
    if (p === '/api/tableau-de-bord') {
      const m = me(); const cs = db.customers.filter((c) => c.merchant_id === m.id && !c.archived).map(withBal);
      const debt = cs.filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance);
      const start = now().slice(0, 8) + '01 00:00:00';
      const mtx = db.tx.filter((t) => t.merchant_id === m.id && t.created_at >= start);
      return { total_du: debt.reduce((s, c) => s + c.balance, 0), nb_debiteurs: debt.length, nb_clients: cs.length, top_debiteurs: debt.slice(0, 5),
        mois: { encaisse: mtx.filter((t) => t.type === 'paiement').reduce((s, t) => s + t.amount, 0), credits: mtx.filter((t) => t.type === 'credit').reduce((s, t) => s + t.amount, 0), relances: db.reminders.filter((r) => r.merchant_id === m.id && r.created_at >= start).length } };
    }
    if ((mm = p.match(/^\/api\/payer\/([\w-]+)(?:\/simuler\/([\w-]+))?$/))) {
      const c = db.customers.find((x) => x.pay_token === mm[1]); if (!c) throw new E(404, 'Lien de paiement invalide.');
      const m = db.merchants.find((x) => x.id === c.merchant_id); const b = bal(c.id);
      if (mm[2]) {
        const pay = db.payments.find((x) => x.reference === mm[2] && x.customer_id === c.id); if (!pay) throw new E(404, 'Paiement introuvable.');
        if (pay.status === 'en_attente') { pay.status = 'reussi'; db.tx.push({ id: id(), merchant_id: m.id, customer_id: c.id, type: 'paiement', amount: pay.amount, method: pay.provider, note: `Paiement en ligne ${pay.reference}`, created_at: now() }); save(); }
        return { paiement: pay };
      }
      if (method === 'GET') return { boutique: m.shop_name, client: c.name, solde: Math.max(0, b), fournisseurs: PROVIDERS, simulation: true };
      const a = amt(body.amount);
      if (!PROVIDERS[body.provider]) throw new E(400, 'Choisissez un moyen de paiement.');
      if (!a || a > b) throw new E(400, 'Montant invalide.');
      const ref = 'ARD-' + rnd(); db.payments.push({ reference: ref, customer_id: c.id, provider: body.provider, amount: a, status: 'en_attente' }); save();
      return { reference: ref, simulation: true };
    }
    throw new E(404, 'Introuvable');
  }

  return { handle, seed, reset: () => { mem = null; try { localStorage.removeItem(KEY); } catch {} } };
})();
