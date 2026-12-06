// Ardoise – application du commerçant (vanilla JS, routage par #).
const $app = document.getElementById('app');
const state = { token: localStorage.getItem('ardoise_token'), moi: null };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fcfa = (n) => `${Math.round(n || 0).toLocaleString('fr-FR')} F`;
const dateFr = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const telAffiche = (p) => (p && p.startsWith('225') ? p.slice(3).replace(/(\d{2})(?=\d)/g, '$1 ') : p || '');
const METHODES = { especes: 'Espèces', wave: 'Wave', orange: 'Orange Money', mtn: 'MTN MoMo', moov: 'Moov Money' };

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.token) { deconnecter(); throw new Error('Session expirée, reconnectez-vous.'); }
  if (!res.ok) throw new Error(data.erreur || 'Une erreur est survenue. Vérifiez votre connexion.');
  return data;
}

function deconnecter() { state.token = null; state.moi = null; localStorage.removeItem('ardoise_token'); location.hash = '#/connexion'; }

function cadre(titre, { retour = false, nav = null } = {}) {
  document.getElementById('entete').hidden = false;
  document.getElementById('titre').textContent = titre;
  document.getElementById('retour').hidden = !retour;
  document.getElementById('nav').hidden = !nav;
  document.querySelectorAll('nav.bas a').forEach((a) => a.classList.toggle('actif', a.dataset.r === nav));
}
document.getElementById('retour').onclick = () => history.back();

function erreur(el, e) { el.innerHTML = `<div class="erreur">${esc(e.message || e)}</div>`; }

// ---------- Écrans ----------
const ecrans = {
  async connexion() {
    document.getElementById('entete').hidden = true; document.getElementById('nav').hidden = true;
    let mode = 'connexion';
    const rendre = () => {
      $app.innerHTML = `
        <div class="logo">📒</div>
        <h1 class="centre" style="margin:8px 0 4px">Ardoise</h1>
        <p class="centre gris" style="margin-top:0">Le cahier de crédit qui se fait payer tout seul.</p>
        <form class="carte" id="f">
          ${mode === 'inscription' ? `
            <label for="shop">Nom de la boutique</label><input id="shop" required placeholder="Ex. Boutique Chez Awa">
            <label for="owner">Votre nom (facultatif)</label><input id="owner" placeholder="Ex. Awa Koné">` : ''}
          <label for="phone">Numéro de téléphone</label><input id="phone" type="tel" inputmode="tel" required placeholder="07 00 00 00 00">
          <label for="pin">Code secret (4 chiffres)</label><input id="pin" type="password" inputmode="numeric" pattern="\\d{4}" maxlength="4" required placeholder="••••">
          <button class="btn btn-vert">${mode === 'connexion' ? 'Se connecter' : 'Créer mon ardoise gratuite'}</button>
          <div id="msg"></div>
        </form>
        <button class="btn btn-lien" id="bascule">${mode === 'connexion' ? 'Pas encore de compte ? Créer un compte' : 'J\'ai déjà un compte'}</button>`;
      document.getElementById('bascule').onclick = () => { mode = mode === 'connexion' ? 'inscription' : 'connexion'; rendre(); };
      document.getElementById('f').onsubmit = async (ev) => {
        ev.preventDefault();
        const v = (id) => document.getElementById(id)?.value;
        try {
          const r = await api(`/api/${mode}`, { method: 'POST', body: { shop_name: v('shop'), owner_name: v('owner'), phone: v('phone'), pin: v('pin') } });
          state.token = r.token; state.moi = r.commercant; localStorage.setItem('ardoise_token', r.token);
          location.hash = '#/';
        } catch (e) { erreur(document.getElementById('msg'), e); }
      };
    };
    rendre();
  },

  async accueil() {
    cadre(state.moi?.shop_name || 'Ardoise', { nav: 'accueil' });
    const d = await api('/api/tableau-de-bord');
    $app.innerHTML = `
      <div class="carte">
        <div class="gris">On vous doit</div>
        <div class="gros rouge">${fcfa(d.total_du)}</div>
        <div class="gris">${d.nb_debiteurs} client${d.nb_debiteurs > 1 ? 's' : ''} sur ${d.nb_clients} ont une dette</div>
      </div>
      <div class="grille">
        <div class="carte"><div class="gris">Encaissé ce mois</div><div style="font-size:22px;font-weight:700" class="vert">${fcfa(d.mois.encaisse)}</div></div>
        <div class="carte"><div class="gris">Crédits ce mois</div><div style="font-size:22px;font-weight:700">${fcfa(d.mois.credits)}</div></div>
      </div>
      <h2>Ceux qui doivent le plus</h2>
      <div class="carte liste">${d.top_debiteurs.length ? d.top_debiteurs.map((c) => `
        <a href="#/client/${c.id}"><span class="nom">${esc(c.name)}</span><span class="rouge">${fcfa(c.balance)}</span></a>`).join('')
        : '<div class="vide">Personne ne vous doit rien. 🎉<br>Ajoutez un client pour commencer.</div>'}</div>
      <p class="gris centre">${d.mois.relances} relance${d.mois.relances > 1 ? 's' : ''} envoyée${d.mois.relances > 1 ? 's' : ''} ce mois</p>
      <a class="fab" href="#/nouveau-client" aria-label="Ajouter un client">+</a>`;
  },

  async clients() {
    cadre('Mes clients', { nav: 'clients' });
    $app.innerHTML = `<input id="q" type="search" placeholder="🔍 Chercher un client"><div class="carte liste" id="l" style="margin-top:12px"></div>
      <a class="fab" href="#/nouveau-client" aria-label="Ajouter un client">+</a>`;
    const charger = async () => {
      const { clients } = await api(`/api/clients?q=${encodeURIComponent(document.getElementById('q').value)}`);
      document.getElementById('l').innerHTML = clients.length ? clients.map((c) => `
        <a href="#/client/${c.id}"><span><span class="nom">${esc(c.name)}</span><br><small class="gris">${esc(telAffiche(c.phone))}</small></span>
        <span class="${c.balance > 0 ? 'rouge' : 'vert'}">${c.balance > 0 ? fcfa(c.balance) : 'À jour'}</span></a>`).join('')
        : '<div class="vide">Aucun client pour l\'instant.</div>';
    };
    let t; document.getElementById('q').oninput = () => { clearTimeout(t); t = setTimeout(charger, 250); };
    await charger();
  },

  async 'nouveau-client'() {
    cadre('Nouveau client', { retour: true });
    $app.innerHTML = `<form class="carte" id="f">
      <label for="n">Nom du client</label><input id="n" required placeholder="Ex. Moussa le tailleur">
      <label for="p">Numéro WhatsApp (pour les relances)</label><input id="p" type="tel" inputmode="tel" placeholder="07 00 00 00 00">
      <label for="m">Il prend à crédit aujourd'hui ? (facultatif)</label><input id="m" inputmode="numeric" placeholder="Montant en FCFA">
      <button class="btn btn-vert">Enregistrer</button><div id="msg"></div></form>`;
    document.getElementById('f').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const { client } = await api('/api/clients', { method: 'POST', body: { name: document.getElementById('n').value, phone: document.getElementById('p').value } });
        const m = document.getElementById('m').value.trim();
        if (m) await api(`/api/clients/${client.id}/operations`, { method: 'POST', body: { type: 'credit', amount: m } });
        location.replace(`#/client/${client.id}`);
      } catch (e) { erreur(document.getElementById('msg'), e); }
    };
  },

  async client(id) {
    const d = await api(`/api/clients/${id}`);
    const c = d.client;
    cadre(c.name, { retour: true });
    let type = 'credit'; let methode = 'especes';
    $app.innerHTML = `
      <div class="carte centre">
        <div class="gris">${c.balance > 0 ? 'Il vous doit' : c.balance < 0 ? 'Vous lui devez (avance)' : 'Compte à jour'}</div>
        <div class="gros ${c.balance > 0 ? 'rouge' : 'vert'}">${fcfa(Math.abs(c.balance))}</div>
        ${c.phone ? `<div class="gris">📞 ${esc(telAffiche(c.phone))}</div>` : '<div class="gris">Pas de numéro</div>'}
        ${c.balance > 0 ? `<button class="btn btn-wa" id="relancer">💬 Relancer sur WhatsApp</button>` : ''}
        <div id="msgR"></div>
      </div>
      <form class="carte" id="f">
        <div class="onglets"><button type="button" data-t="credit" class="credit actif">➕ Il prend à crédit</button><button type="button" data-t="paiement" class="paiement">✅ Il rembourse</button></div>
        <label for="m">Montant (FCFA)</label><input id="m" inputmode="numeric" required placeholder="0">
        <div class="montants">${[500, 1000, 2000, 5000, 10000, 25000].map((v) => `<button type="button" data-v="${v}">${v.toLocaleString('fr-FR')}</button>`).join('')}</div>
        <div id="meth" hidden><label>Payé par</label><select id="ms">${Object.entries(METHODES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <label for="note">Note (facultatif)</label><input id="note" placeholder="Ex. 2 sacs de riz">
        <button class="btn btn-rouge" id="ok">Enregistrer le crédit</button><div id="msg"></div>
      </form>
      <h2>Historique</h2>
      <div class="carte">${d.operations.length ? d.operations.map((o) => `
        <div class="op"><div><b class="${o.type === 'credit' ? 'rouge' : 'vert'}">${o.type === 'credit' ? '+ ' : '− '}${fcfa(o.amount)}</b>
          <small>${o.type === 'credit' ? 'Crédit' : `Remboursement · ${METHODES[o.method] || ''}`}${o.note ? ` · ${esc(o.note)}` : ''}</small></div>
          <div style="text-align:right"><small>${dateFr(o.created_at)}</small><button data-annuler="${o.id}">Annuler</button></div></div>`).join('')
        : '<div class="vide">Aucune opération.</div>'}</div>
      <details class="carte"><summary>Modifier le client</summary>
        <label for="en">Nom</label><input id="en" value="${esc(c.name)}">
        <label for="ep">Numéro WhatsApp</label><input id="ep" type="tel" value="${esc(telAffiche(c.phone))}">
        <button class="btn btn-blanc" id="sauver">Enregistrer</button>
        <button class="btn btn-lien" id="archiver">Retirer ce client de la liste</button>
      </details>`;
    const ok = document.getElementById('ok');
    document.querySelectorAll('.onglets button').forEach((b) => b.onclick = () => {
      type = b.dataset.t;
      document.querySelectorAll('.onglets button').forEach((x) => x.classList.toggle('actif', x === b));
      document.getElementById('meth').hidden = type !== 'paiement';
      ok.className = `btn ${type === 'credit' ? 'btn-rouge' : 'btn-vert'}`;
      ok.textContent = type === 'credit' ? 'Enregistrer le crédit' : 'Enregistrer le remboursement';
    });
    document.querySelectorAll('.montants button').forEach((b) => b.onclick = () => { document.getElementById('m').value = b.dataset.v; });
    document.getElementById('f').onsubmit = async (ev) => {
      ev.preventDefault(); methode = document.getElementById('ms').value;
      try {
        await api(`/api/clients/${id}/operations`, { method: 'POST', body: { type, amount: document.getElementById('m').value, method: methode, note: document.getElementById('note').value } });
        route();
      } catch (e) { erreur(document.getElementById('msg'), e); }
    };
    document.querySelectorAll('[data-annuler]').forEach((b) => b.onclick = async () => {
      if (!confirm('Annuler cette opération ?')) return;
      try { await api(`/api/operations/${b.dataset.annuler}`, { method: 'DELETE' }); route(); } catch (e) { alert(e.message); }
    });
    const rel = document.getElementById('relancer');
    if (rel) rel.onclick = async () => {
      try {
        const r = await api(`/api/clients/${id}/relance`, { method: 'POST', body: { mode: 'lien' } });
        window.open(r.lien_whatsapp, '_blank');
        document.getElementById('msgR').innerHTML = '<div class="info">WhatsApp s\'ouvre avec le message prêt. Il ne reste qu\'à appuyer sur Envoyer.</div>';
      } catch (e) { erreur(document.getElementById('msgR'), e); }
    };
    document.getElementById('sauver').onclick = async () => {
      try { await api(`/api/clients/${id}`, { method: 'PATCH', body: { name: document.getElementById('en').value, phone: document.getElementById('ep').value } }); route(); } catch (e) { alert(e.message); }
    };
    document.getElementById('archiver').onclick = async () => {
      if (!confirm('Retirer ce client de la liste ? Son historique est conservé.')) return;
      await api(`/api/clients/${id}`, { method: 'PATCH', body: { archived: true } }); location.replace('#/clients');
    };
  },

  async reglages() {
    cadre('Réglages', { nav: 'reglages' });
    const { commercant: m } = await api('/api/moi'); state.moi = m;
    $app.innerHTML = `
      <form class="carte" id="f">
        <label for="s">Nom de la boutique</label><input id="s" value="${esc(m.shop_name)}">
        <label for="w">Votre numéro Wave (pour recevoir)</label><input id="w" type="tel" value="${esc(telAffiche(m.wave_number))}">
        <label for="o">Votre numéro Orange Money</label><input id="o" type="tel" value="${esc(telAffiche(m.om_number))}">
        <div class="switch" style="margin-top:18px"><label for="a" style="margin:0">Relances automatiques chaque semaine</label><input type="checkbox" id="a" ${m.auto_reminders ? 'checked' : ''}></div>
        <button class="btn btn-vert">Enregistrer</button><div id="msg"></div>
      </form>
      <div class="carte"><b>Formule ${m.plan === 'gratuit' ? 'gratuite' : 'Pro'}</b><br>
        <span class="gris">${m.plan === 'gratuit' ? `Jusqu'à ${m.free_limit} clients. La formule Pro (clients illimités, relances automatiques) arrive bientôt.` : 'Clients illimités.'}</span></div>
      <div class="carte gris">Compte : ${esc(telAffiche(m.phone))}</div>
      <button class="btn btn-blanc" id="dec">Se déconnecter</button>`;
    document.getElementById('f').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await api('/api/moi', { method: 'PATCH', body: { shop_name: document.getElementById('s').value, wave_number: document.getElementById('w').value, om_number: document.getElementById('o').value, auto_reminders: document.getElementById('a').checked } });
        state.moi = r.commercant; document.getElementById('msg').innerHTML = '<div class="info">C\'est enregistré.</div>';
      } catch (e) { erreur(document.getElementById('msg'), e); }
    };
    document.getElementById('dec').onclick = async () => { await api('/api/deconnexion', { method: 'POST' }).catch(() => {}); deconnecter(); };
  },
};

async function route() {
  const [, nom = '', param] = location.hash.split('/');
  if (!state.token && nom !== 'connexion') { location.hash = '#/connexion'; return; }
  const ecran = ecrans[nom || 'accueil'] || ecrans.accueil;
  try {
    if (state.token && !state.moi && nom !== 'connexion') state.moi = (await api('/api/moi')).commercant;
    await ecran(param);
  } catch (e) { erreur($app, e); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
