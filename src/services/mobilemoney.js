// Paiements mobile money. SIMULÉ : chaque fournisseur réel (Wave Business API, Orange Money
// Web Payment, MTN MoMo, Moov Flooz) ou un agrégateur (CinetPay, PayDunya, FedaPay) se branche
// dans createCheckout() et dans le webhook /api/webhooks/paiement.
const { token } = require('../util');

const PROVIDERS = {
  wave: { label: 'Wave', color: '#1dc4ff' },
  orange: { label: 'Orange Money', color: '#ff7900' },
  mtn: { label: 'MTN MoMo', color: '#b8860b' },
  moov: { label: 'Moov Money', color: '#0066b3' },
};

function isSimulated() {
  return !process.env.PAYMENT_API_KEY;
}

async function createCheckout({ provider, amount, payToken }) {
  const reference = `ARD-${token(9)}`;
  if (isSimulated()) {
    return { reference, checkoutUrl: `/payer.html?t=${payToken}&simulation=${reference}`, simulated: true };
  }
  // TODO : appeler l'agrégateur choisi et renvoyer son URL de paiement.
  throw new Error('Fournisseur de paiement non configuré');
}

module.exports = { PROVIDERS, createCheckout, isSimulated };
