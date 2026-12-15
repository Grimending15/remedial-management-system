/*
 * Create the first superadmin account in the connected database.
 * Usage (from server/, with DB_NAME pointing at the target database):
 *   ADMIN_NAME="Jane Doe" ADMIN_EMAIL=admin@school ADMIN_PHONE=0712345678 ADMIN_PASSWORD='strong-secret' node scripts/create-admin.js
 * The account is created with must_change_password=1 so the password must
 * be changed at first sign-in. Existing account with same email/phone aborts.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const { normalizePhone } = require('../src/shared/utils/phone');

(async () => {
  const name = String(process.env.ADMIN_NAME || '').trim();
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const phone = normalizePhone(process.env.ADMIN_PHONE);
  const password = String(process.env.ADMIN_PASSWORD || '');

  if (!name || !email || !phone || password.length < 10) {
    console.error('Set ADMIN_NAME, ADMIN_EMAIL, ADMIN_PHONE (valid KE number) and ADMIN_PASSWORD (>= 10 chars).');
    process.exit(1);
  }

  const { sequelize, User, Role, UserRole, UserSection, Section } = require('../src/database/models');
  try {
    const existing = await User.findOne({ where: { [require('sequelize').Op.or]: [{ email }, { phone }] } });
    if (existing) {
      console.error(`An account already exists for ${email} / ${phone} (user id ${existing.id}). Aborting.`);
      process.exit(1);
    }
    const role = await Role.findOne({ where: { slug: 'superadmin' } });
    if (!role) {
      console.error('superadmin role not found — initialise the deployment DB first (scripts/init-deployment-db.js).');
      process.exit(1);
    }
    const user = await sequelize.transaction(async (transaction) => {
      const created = await User.create({
        user_type: 'STAFF',
        full_name: name,
        email,
        phone,
        password_hash: await bcrypt.hash(password, 10),
        must_change_password: true,
        is_active: true,
      }, { transaction });
      await UserRole.create({ user_id: created.id, role_id: role.id }, { transaction });
      const sections = await Section.findAll({ attributes: ['id'], transaction });
      if (sections.length) {
        await UserSection.bulkCreate(
          sections.map((s) => ({ user_id: created.id, section_id: s.id })),
          { transaction, ignoreDuplicates: true },
        );
      }
      return created;
    });
    console.log(`Superadmin created: id=${user.id} email=${email} (password must be changed at first sign-in)`);
  } finally {
    await sequelize.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
