const { test } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');

async function setup() {
  const app = createApp({ dbFile: ':memory:' });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let tok = null;
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  return { app, server, call, setToken: (t) => { tok = t; } };
}

test('parcours complet : inscription, crédit, relance, paiement mobile money', async () => {
  const { server, call, setToken } = await setup();
  try {
    let r = await call('POST', '/api/inscription', { shop_name: 'Chez Awa', phone: '07 08 09 10 11', pin: '1234' });
    assert.equal(r.status, 201); assert.equal(r.data.commercant.phone, '2250708091011');
    assert.equal((await call('POST', '/api/connexion', { phone: '0708091011', pin: '0000' })).status, 401);
    r = await call('POST', '/api/connexion', { phone: '+225 0708091011', pin: '1234' });
    assert.equal(r.status, 200); setToken(r.data.token);

    r = await call('POST', '/api/clients', { name: 'Moussa', phone: '0102030405' });
    assert.equal(r.status, 201); const id = r.data.client.id;
    await call('POST', `/api/clients/${id}/operations`, { type: 'credit', amount: '15 000', note: 'riz' });
    r = await call('POST', `/api/clients/${id}/operations`, { type: 'paiement', amount: 5000, method: 'wave' });
    assert.equal(r.data.client.balance, 10000);
    assert.equal((await call('POST', `/api/clients/${id}/operations`, { type: 'credit', amount: -3 })).status, 400);

    r = await call('POST', `/api/clients/${id}/relance`, { mode: 'lien' });
    assert.match(r.data.lien_whatsapp, /^https:\/\/wa\.me\/2250102030405\?text=/);
    assert.match(r.data.message, /10 000 FCFA/);

    r = await call('GET', `/api/clients/${id}`);
    const payTok = new URL(r.data.lien_paiement).searchParams.get('t');
    setToken(null);
    r = await call('GET', `/api/payer/${payTok}`);
    assert.equal(r.data.solde, 10000); assert.equal(r.data.boutique, 'Chez Awa');
    assert.equal((await call('POST', `/api/payer/${payTok}`, { provider: 'orange', amount: 20000 })).status, 400);
    r = await call('POST', `/api/payer/${payTok}`, { provider: 'orange', amount: 4000 });
    assert.equal(r.status, 201);
    await call('POST', `/api/payer/${payTok}/simuler/${r.data.reference}`, {});
    await call('POST', `/api/payer/${payTok}/simuler/${r.data.reference}`, {}); // idempotent
    assert.equal((await call('GET', `/api/payer/${payTok}`)).data.solde, 6000);
  } finally { server.close(); }
});

test('isolation entre commerçants et limite de la formule gratuite', async () => {
  const { server, call, setToken } = await setup();
  try {
    const a = await call('POST', '/api/inscription', { shop_name: 'A', phone: '0700000001', pin: '1111' });
    setToken(a.data.token);
    const c = await call('POST', '/api/clients', { name: 'Client A' });
    const b = await call('POST', '/api/inscription', { shop_name: 'B', phone: '0700000002', pin: '2222' });
    setToken(b.data.token);
    assert.equal((await call('GET', `/api/clients/${c.data.client.id}`)).status, 404);
    for (let i = 0; i < 20; i++) assert.equal((await call('POST', '/api/clients', { name: `C${i}` })).status, 201);
    assert.equal((await call('POST', '/api/clients', { name: 'trop' })).status, 402);
  } finally { server.close(); }
});

test('relances automatiques hebdomadaires (simulées)', async () => {
  const { app, server, call, setToken } = await setup();
  try {
    const a = await call('POST', '/api/inscription', { shop_name: 'A', phone: '0700000003', pin: '1111' });
    setToken(a.data.token);
    await call('PATCH', '/api/moi', { auto_reminders: true });
    const c = await call('POST', '/api/clients', { name: 'Koffi', phone: '0505050505' });
    await call('POST', `/api/clients/${c.data.client.id}/operations`, { type: 'credit', amount: 3000 });
    await call('POST', '/api/clients', { name: 'Sans dette', phone: '0505050506' });
    assert.equal(await app.locals.runAutoReminders(), 1);
    assert.equal(await app.locals.runAutoReminders(), 0); // pas deux fois dans la semaine
  } finally { server.close(); }
});
