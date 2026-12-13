const bcrypt = require('bcryptjs');
const { normalizePhone } = require('../../shared/utils/phone');

async function verifyLoginPassword(user, password) {
  const submittedPassword = String(password);
  if (!user.must_change_password) {
    return bcrypt.compare(submittedPassword, user.password_hash);
  }

  // Default password is the account phone: accept 07…, 01…, 7…, +254…, 254…
  // (with optional spaces/dashes) as long as it normalizes to the account phone.
  const accountPhone = normalizePhone(user.phone);
  const normalizedSubmittedPassword = normalizePhone(submittedPassword);
  if (!accountPhone || !normalizedSubmittedPassword || normalizedSubmittedPassword !== accountPhone) {
    return false;
  }

  if (await bcrypt.compare(normalizedSubmittedPassword, user.password_hash)) return true;
  // Legacy hashes may have been stored against the raw/local form.
  const localForm = `0${accountPhone.slice(3)}`;
  return bcrypt.compare(localForm, user.password_hash);
}

module.exports = { verifyLoginPassword };
