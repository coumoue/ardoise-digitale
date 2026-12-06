// Construit demo/index.html : une démo autonome (sans serveur) à partir de l'application.
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
let app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock.js'), 'utf8');
const rep = (a, b) => { if (!app.includes(a)) throw new Error('Introuvable : ' + a); app = app.split(a).join(b); };

// Stockage : localStorage peut être indisponible.
rep("localStorage.getItem('ardoise_token')", "(()=>{try{return localStorage.getItem('ardoise_token')}catch{return null}})()");
rep("localStorage.setItem('ardoise_token', r.token);", "try{localStorage.setItem('ardoise_token', r.token)}catch{}");
rep("localStorage.removeItem('ardoise_token');", "try{localStorage.removeItem('ardoise_token')}catch{}");
// API : le serveur est remplacé par DEMO.handle.
rep(/async function api\(path, opts = \{\}\) \{[\s\S]*?\n\}\n/.exec(app)[0], `async function api(path, opts = {}) {
  try { return JSON.parse(JSON.stringify(DEMO.handle(opts.method || 'GET', path, opts.body || {}, state.token))); }
  catch (e) { if (e.status === 401 && state.token) { deconnecter(); } throw e; }
}
`);
// Navigation interne (pas de #/chemin dans l'URL de l'artifact).
rep("location.hash = '#/';", "go('#/');");
rep("location.replace(`#/client/${client.id}`);", "go(`#/client/${client.id}`, true);");
rep("location.replace('#/clients');", "go('#/clients', true);");
rep("document.getElementById('retour').onclick = () => history.back();", "document.getElementById('retour').onclick = () => back();");
rep("const [, nom = '', param] = location.hash.split('/');", "const [, nom = '', param] = cur.split('/');");
rep("if (!state.token && nom !== 'connexion') { location.hash = '#/connexion'; return; }",
  "if (nom === 'payer') { await ecrans.payer(param); window.scrollTo(0, 0); return; }\n  if (!state.token && nom !== 'connexion') { cur = '#/connexion'; return route(); }");
rep("location.hash = '#/connexion';", "go('#/connexion');");
rep("window.addEventListener('hashchange', route);\nroute();\nif ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});", "DEMO.seed();\nroute();");
// Boîtes de dialogue intégrées (alert/confirm bloqués dans l'artifact).
rep("if (!confirm('Annuler cette opération ?')) return;", "if (!(await ask('Annuler cette opération ?'))) return;");
rep("if (!confirm('Retirer ce client de la liste ? Son historique est conservé.')) return;", "if (!(await ask('Retirer ce client de la liste ? Son historique est conservé.'))) return;");
rep("alert(e.message)", "toast(e.message)");
// Relance : afficher le message et les liens au lieu d'ouvrir une fenêtre.
rep(`window.open(r.lien_whatsapp, '_blank');
        document.getElementById('msgR').innerHTML = '<div class="info">WhatsApp s\\'ouvre avec le message prêt. Il ne reste qu\\'à appuyer sur Envoyer.</div>';`,
  `document.getElementById('msgR').innerHTML = \`<div class="info" style="text-align:left"><b>Message prêt à envoyer :</b><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:8px 0">\${esc(r.message)}</pre>
          <a class="btn btn-wa" href="\${esc(r.lien_whatsapp)}" target="_blank" rel="noopener">Ouvrir WhatsApp</a>
          <button class="btn btn-blanc" id="voirPayer">Voir la page de paiement du client</button></div>\`;
        document.getElementById('voirPayer').onclick = () => go('#/payer/' + r.pay_token);`);
// Connexion : bouton pour la boutique de démonstration.
rep("<button class=\"btn btn-lien\" id=\"bascule\">", "<button class=\"btn btn-blanc\" id=\"demo\">Essayer avec la boutique de démonstration</button>\n        <button class=\"btn btn-lien\" id=\"bascule\">");
rep("document.getElementById('bascule').onclick", "document.getElementById('demo').onclick = async () => { const r = await api('/api/connexion', { method: 'POST', body: { phone: '0700000000', pin: '1234' } }); state.token = r.token; state.moi = r.commercant; try{localStorage.setItem('ardoise_token', r.token)}catch{} go('#/'); };\n      document.getElementById('bascule').onclick");
// Réglages : remise à zéro de la démo.
rep("<button class=\"btn btn-blanc\" id=\"dec\">Se déconnecter</button>`;", "<button class=\"btn btn-blanc\" id=\"dec\">Se déconnecter</button><button class=\"btn btn-lien\" id=\"raz\">Effacer les données de la démo</button>`;\n    document.getElementById('raz').onclick = async () => { if (!(await ask('Effacer toutes les données de la démo ?'))) return; DEMO.reset(); deconnecter(); };");

const extra = `
let cur = '#/'; const pile = [];
function go(h, remplacer) { if (!remplacer && cur !== h) pile.push(cur); cur = h; route(); }
function back() { cur = pile.pop() || '#/'; route(); }
document.addEventListener('click', (e) => { const a = e.target.closest('a[href^="#/"]'); if (a) { e.preventDefault(); go(a.getAttribute('href')); } });
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3500); }
function ask(msg) { return new Promise((res) => { const d = document.createElement('div'); d.className = 'voile';
  d.innerHTML = '<div class="carte boite"><p></p><div class="deux"><button class="btn btn-blanc" data-r="0">Non</button><button class="btn btn-vert" data-r="1">Oui</button></div></div>';
  d.querySelector('p').textContent = msg; d.onclick = (e) => { const b = e.target.closest('[data-r]'); if (b || e.target === d) { d.remove(); res(b?.dataset.r === '1'); } }; document.body.appendChild(d); }); }
ecrans.payer = async (t) => {
  document.getElementById('nav').hidden = true;
  cadre('Page vue par le client', { retour: true }); document.getElementById('nav').hidden = true;
  const d = await api('/api/payer/' + t).catch((e) => { erreur($app, e); return null; }); if (!d) return;
  if (d.solde <= 0) { $app.innerHTML = \`<div class="carte centre"><div class="gros vert">✅</div><p>Bonjour \${esc(d.client)}, votre ardoise chez <b>\${esc(d.boutique)}</b> est à jour. Merci !</p></div>\`; return; }
  let choix = null;
  $app.innerHTML = \`<p class="gris centre" style="font-size:14px">Voici ce que voit le client en cliquant sur le lien du message.</p>
    <div class="carte centre"><div class="gris">Bonjour \${esc(d.client)}, vous devez à \${esc(d.boutique)}</div><div class="gros rouge">\${fcfa(d.solde)}</div></div>
    <div class="carte"><label>Choisissez votre moyen de paiement</label>
      <div class="fournisseurs">\${Object.entries(d.fournisseurs).map(([k, f]) => \`<button data-k="\${k}" style="color:\${f.color}">\${f.label}</button>\`).join('')}</div>
      <label for="mp">Montant à payer</label><input id="mp" inputmode="numeric" value="\${d.solde}">
      <button class="btn btn-vert" id="go">Payer</button><div id="msg"></div>
      <p class="gris" style="font-size:13px">Démonstration : aucun argent réel n'est débité.</p></div>\`;
  document.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => { choix = b.dataset.k; document.querySelectorAll('[data-k]').forEach((x) => { x.classList.toggle('actif', x === b); x.style.borderColor = x === b ? x.style.color : ''; }); });
  document.getElementById('go').onclick = async () => {
    try {
      if (!choix) throw new Error('Choisissez Wave, Orange Money, MTN ou Moov.');
      const r = await api('/api/payer/' + t, { method: 'POST', body: { provider: choix, amount: document.getElementById('mp').value } });
      $app.innerHTML = \`<div class="carte centre"><p><b>Validation \${esc(d.fournisseurs[choix].label)}</b></p><p class="gris">En vrai, le client confirme ici avec son code secret mobile money.</p>
        <button class="btn btn-vert" id="ok">Simuler un paiement réussi</button></div>\`;
      document.getElementById('ok').onclick = async () => {
        const p = await api('/api/payer/' + t + '/simuler/' + r.reference, { method: 'POST' });
        $app.innerHTML = \`<div class="carte centre"><div class="gros vert">✅</div><p>Paiement de <b>\${fcfa(p.paiement.amount)}</b> reçu par \${esc(d.boutique)}.</p><p class="gris">L'ardoise du client est mise à jour automatiquement.</p>
          \${state.token ? '<button class="btn btn-vert" id="ret">Retour à la boutique</button>' : ''}</div>\`;
        const ret = document.getElementById('ret'); if (ret) ret.onclick = () => back();
      };
    } catch (e) { erreur(document.getElementById('msg'), e); }
  };
};
`;
app = app.replace("DEMO.seed();\nroute();", extra + "\nDEMO.seed();\nroute();");

const extraCss = `.toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#1d2521;color:#fff;padding:12px 18px;border-radius:12px;z-index:20;max-width:90vw}
.voile{position:fixed;inset:0;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;z-index:30;padding:20px}.boite{max-width:420px;width:100%}
.bandeau{background:#fff6d6;color:#6b5200;font-size:13px;text-align:center;padding:6px 12px}`;

const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0a7d4f">
<title>Ardoise – démo</title>
<style>
${css}
${extraCss}
</style>
</head>
<body>
<div class="bandeau">Démo : les données restent sur cet appareil, WhatsApp et le paiement sont simulés.</div>
<header class="top" id="entete" hidden><div class="in"><button id="retour" aria-label="Retour" hidden>←</button><h1 id="titre">Ardoise</h1></div></header>
<main id="app"></main>
<nav class="bas" id="nav" hidden>
  <a href="#/" data-r="accueil"><span>🏠</span>Accueil</a>
  <a href="#/clients" data-r="clients"><span>👥</span>Clients</a>
  <a href="#/reglages" data-r="reglages"><span>⚙️</span>Réglages</a>
</nav>
<script>
{
${mock}
${app}
}
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('demo/index.html', html.length, 'octets');
