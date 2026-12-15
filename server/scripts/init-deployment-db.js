/*
 * Create a clean, deployment-ready database:
 *  - identical schema to the development database (all models synced)
 *  - only essential reference seed copied across: roles, permissions,
 *    role_permissions, sections
 *  - NO users, learners, timetables, payments or other mock/operational data
 *
 * Usage (from server/):
 *   node scripts/init-deployment-db.js [targetDbName]
 * Defaults to remedial_management_prod. Source DB defaults to DB_NAME in .env
 * (override with SOURCE_DB_NAME). Re-running is safe: existing tables/data in
 * the target are kept (sync without force, seed rows ignored on conflict).
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const targetDb = process.argv[2] || process.env.TARGET_DB_NAME || 'remedial_management_prod';
const sourceDb = process.env.SOURCE_DB_NAME || process.env.DB_NAME || 'remedial_management';
if (targetDb === sourceDb) {
  console.error(`Refusing to initialise: target (${targetDb}) equals source (${sourceDb}).`);
  process.exit(1);
}
// Point the app models at the target DB before they are required.
process.env.DB_NAME = targetDb;

const mysql = require('mysql2/promise');
const { Sequelize } = require('sequelize');

(async () => {
  const adminConn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  });
  await adminConn.query(
    `CREATE DATABASE IF NOT EXISTS \`${targetDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  console.log(`Database ${targetDb} ready`);
  await adminConn.end();

  const { sequelize, Role, Permission, RolePermission, Section } = require('../src/database/models');

  await sequelize.sync();
  console.log('Schema synced (all tables created if missing)');

  const source = new Sequelize(sourceDb, process.env.DB_USER || 'root', process.env.DB_PASSWORD || '', {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    dialect: 'mysql',
    logging: false,
  });
  const copyTable = async (model, table, orderBy) => {
    const [rows] = await source.query(`SELECT * FROM \`${table}\` ORDER BY \`${orderBy}\``);
    if (rows.length) {
      await model.bulkCreate(rows, { ignoreDuplicates: true, logging: false });
    }
    console.log(`${table}: ${rows.length} reference rows copied`);
  };
  try {
    await copyTable(Role, 'roles', 'id');
    await copyTable(Permission, 'permissions', 'id');
    await copyTable(RolePermission, 'role_permissions', 'id');
    await copyTable(Section, 'sections', 'id');

    // Generated helper column + its unique constraint (exists in the source
    // DB from earlier migrations; model sync alone does not create it).
    const [genCols] = await sequelize.query(
      `SELECT COUNT(*) c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='${targetDb}' AND TABLE_NAME='teacher_subject_assignments' AND COLUMN_NAME='teacher_subject_stream_key'`,
    );
    if (!genCols[0].c) {
      await sequelize.query(
        "ALTER TABLE teacher_subject_assignments ADD COLUMN teacher_subject_stream_key int(11) GENERATED ALWAYS AS (ifnull(`stream_id`,0)) STORED",
      );
      console.log('teacher_subject_stream_key generated column added');
    }

    // Copy custom idx_*/uniq_* indexes from the source DB (performance
    // indexes added by earlier migrations; model sync does not create them).
    const [idxRows] = await source.query(
      `SELECT TABLE_NAME tbl, INDEX_NAME name, NON_UNIQUE uniq, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) cols
       FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='${sourceDb}' AND (INDEX_NAME LIKE 'idx_%' OR INDEX_NAME LIKE 'uniq_%')
       GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE`,
    );
    let added = 0;
    for (const r of idxRows) {
      const [[exists]] = await sequelize.query(
        `SELECT COUNT(*) c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='${targetDb}' AND TABLE_NAME=? AND INDEX_NAME=?`,
        { replacements: [r.tbl, r.name] },
      );
      if (exists.c > 0) continue;
      const unique = Number(r.uniq) === 0 ? 'UNIQUE ' : '';
      const colList = String(r.cols).split(',').map((c) => `\`${c}\``).join(', ');
      await sequelize.query(`CREATE ${unique}INDEX \`${r.name}\` ON \`${r.tbl}\` (${colList})`);
      added += 1;
    }
    console.log(`custom indexes copied: ${added}`);
  } finally {
    await source.close();
  }

  const [counts] = await sequelize.query(
    `SELECT (SELECT COUNT(*) FROM roles) roles, (SELECT COUNT(*) FROM permissions) permissions, (SELECT COUNT(*) FROM role_permissions) rolePermissions, (SELECT COUNT(*) FROM sections) sections, (SELECT COUNT(*) FROM users) users, (SELECT COUNT(*) FROM students) students`,
  );
  console.log('Target summary:', JSON.stringify(counts[0]));
  await sequelize.close();
  console.log(`Deployment DB ready: ${targetDb}`);
  console.log('Next: create the first superadmin with scripts/create-admin.js, then point DB_NAME at this database in production .env');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
