function normalizePhone(phone) {
  if (!phone) return null;
  let digits = String(phone).replace(/[^\d+]/g, '').replace(/^\+/, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = '49' + digits.slice(1); // deutsche Ortsvorwahl -> Landesvorwahl
  return digits || null;
}

function toJid(phone) {
  return `${normalizePhone(phone)}@s.whatsapp.net`;
}

module.exports = { normalizePhone, toJid };
