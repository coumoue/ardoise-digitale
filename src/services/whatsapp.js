// Relances WhatsApp.
// - Mode "lien" (gratuit, disponible tout de suite) : ouvre WhatsApp sur le téléphone du
//   commerçant avec le message déjà écrit (lien wa.me).
// - Mode "auto" : envoi automatique via l'API WhatsApp Business (Meta Cloud API ou un
//   fournisseur comme 360dialog/Twilio). SIMULÉ tant que WHATSAPP_TOKEN n'est pas fourni.
const { fcfa } = require('../util');

function buildReminderMessage({ shopName, customerName, balance, payUrl }) {
  return [
    `Bonjour ${customerName},`,
    `Petit rappel de la boutique ${shopName} : il reste ${fcfa(balance)} sur votre ardoise.`,
    `Vous pouvez régler par Wave, Orange Money, MTN ou Moov ici : ${payUrl}`,
    `Merci et bonne journée !`,
    `(envoyé avec Ardoise)`,
  ].join('\n');
}

function buildWaLink(phone, message) {
  const base = phone ? `https://wa.me/${phone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

async function sendAutomatic({ phone, message }) {
  if (!process.env.WHATSAPP_TOKEN || !process.env.WHATSAPP_PHONE_ID) {
    console.log(`[WhatsApp simulé] -> ${phone}\n${message}\n`);
    return { status: 'simule' };
  }
  // Branchement réel (Meta Cloud API). Hors fenêtre de 24 h, Meta impose un modèle de
  // message approuvé : remplacez "text" par "template" une fois le modèle validé.
  const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: phone, type: 'text', text: { body: message } }),
  });
  return { status: res.ok ? 'envoye' : 'echec' };
}

module.exports = { buildReminderMessage, buildWaLink, sendAutomatic };
