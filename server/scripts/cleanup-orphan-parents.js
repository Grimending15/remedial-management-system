const { sequelize } = require('../src/config/db.js');
(async () => {
  const [before] = await sequelize.query(`SELECT COUNT(*) c FROM users WHERE user_type='PARENT' AND NOT EXISTS (SELECT 1 FROM parent_students ps WHERE ps.parent_id=users.id)`);
  console.log('orphan parents to remove:', before[0].c);
  await sequelize.transaction(async (t) => {
    await sequelize.query(`DELETE ur FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE u.user_type='PARENT' AND NOT EXISTS (SELECT 1 FROM parent_students ps WHERE ps.parent_id=u.id)`, { transaction: t });
    await sequelize.query(`DELETE us FROM user_sections us JOIN users u ON u.id=us.user_id WHERE u.user_type='PARENT' AND NOT EXISTS (SELECT 1 FROM parent_students ps WHERE ps.parent_id=u.id)`, { transaction: t });
    await sequelize.query(`DELETE FROM users WHERE user_type='PARENT' AND NOT EXISTS (SELECT 1 FROM parent_students ps WHERE ps.parent_id=users.id)`, { transaction: t });
  });
  const [after] = await sequelize.query(`SELECT (SELECT COUNT(*) FROM users WHERE user_type='PARENT' AND NOT EXISTS (SELECT 1 FROM parent_students ps WHERE ps.parent_id=users.id)) orphanParents, (SELECT COUNT(*) FROM users) totalUsers`);
  console.log('after:', JSON.stringify(after));
  await sequelize.close();
})().catch((e) => { console.error(e); process.exit(1); });
