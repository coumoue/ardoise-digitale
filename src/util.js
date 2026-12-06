const crypto = require('crypto');

// Normalise un numéro ivoirien (10 chiffres) ou international au format 225XXXXXXXXXX.
function normalizePhone(input, defaultCountry = process.env.DEFAULT_COUNTRY_CODE || '225') {
  if (!input) return null;
  let d = String(input).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.length <= 10) d = defaultCountry + d;
  if (d.length < 8 || d.length > 15) return null;
  return d;
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPin(pin, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(String(pin), salt, 32);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

const token = (n = 24) => crypto.randomBytes(n).toString('base64url');

const fcfa = (n) => `${Math.round(n).toLocaleString('fr-FR').replace(/ | /g, ' ')} FCFA`;

function parseAmount(v) {
  const n = Number(String(v ?? '').replace(/[\s  ]/g, ''));
  return Number.isInteger(n) && n > 0 && n <= 100000000 ? n : null;
}

module.exports = { normalizePhone, hashPin, verifyPin, token, fcfa, parseAmount };
