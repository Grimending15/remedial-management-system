require('dotenv').config();
const { sequelize } = require('../../config/db');
const { Role, Permission, RolePermission } = require('../models');

async function hasColumn(tableName, columnName) {
  const [rows] = await sequelize.query(
    `SELECT COUNT(*) AS column_count
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = :tableName
       AND column_name = :columnName`,
    { replacements: { tableName, columnName } }
  );
  return Number(rows[0].column_count) > 0;
}

async function hasUniqueIndex(tableName, columnsToFind) {
  const [indexes] = await sequelize.query(`SHOW INDEX FROM \`${tableName}\``);
  const groupedIndexes = new Map();
  for (const index of indexes) {
    if (Number(index.Non_unique) !== 0 || index.Key_name === 'PRIMARY') continue;
    const fields = groupedIndexes.get(index.Key_name) || [];
    fields[Number(index.Seq_in_index) - 1] = index.Column_name;
    groupedIndexes.set(index.Key_name, fields);
  }
  return [...groupedIndexes.values()].some(
    (fields) => fields.length === columnsToFind.length &&
      fields.every((field, index) => field === columnsToFind[index])
  );
}

async function migrateStaffNumber() {
  const hasTscNumber = await hasColumn('users', 'tsc_number');
  const hasStaffNumber = await hasColumn('users', 'staff_number');

  if (hasTscNumber && !hasStaffNumber) {
    await sequelize.query(
      'ALTER TABLE `users` CHANGE COLUMN `tsc_number` `staff_number` VARCHAR(40) NULL'
    );
    console.log('Renamed users.tsc_number to users.staff_number.');
  } else if (hasTscNumber && hasStaffNumber) {
    const [conflicts] = await sequelize.query(
      `SELECT old_user.id, old_user.tsc_number, new_user.id AS conflicting_user_id
       FROM users old_user
       JOIN users new_user
         ON new_user.staff_number = old_user.tsc_number
        AND new_user.id <> old_user.id
       WHERE old_user.tsc_number IS NOT NULL
         AND old_user.staff_number IS NULL
       LIMIT 10`
    );
    if (conflicts.length) {
      throw new Error(
        `Cannot merge staff numbers because values conflict between accounts: ${JSON.stringify(conflicts)}`
      );
    }

    await sequelize.query(
      'UPDATE `users` SET `staff_number` = `tsc_number` WHERE `staff_number` IS NULL'
    );
    await sequelize.query('ALTER TABLE `users` DROP COLUMN `tsc_number`');
    console.log('Merged legacy TSC values into users.staff_number and removed users.tsc_number.');
  } else if (!hasStaffNumber) {
    await sequelize.query(
      'ALTER TABLE `users` ADD COLUMN `staff_number` VARCHAR(40) NULL'
    );
    console.log('Added users.staff_number.');
  }

  const [duplicates] = await sequelize.query(
    `SELECT staff_number, COUNT(*) AS account_count
     FROM users
     WHERE staff_number IS NOT NULL
     GROUP BY staff_number
     HAVING COUNT(*) > 1`
  );
  if (duplicates.length) {
    throw new Error(`Cannot enforce unique staff numbers: ${JSON.stringify(duplicates)}`);
  }
  if (!(await hasUniqueIndex('users', ['staff_number']))) {
    await sequelize.query(
      'ALTER TABLE `users` ADD UNIQUE INDEX `users_staff_number_unique` (`staff_number`)'
    );
  }
}

async function migrateParentSlots() {
  const [overLimit] = await sequelize.query(
    `SELECT student_id, COUNT(*) AS parent_count
     FROM parent_students
     GROUP BY student_id
     HAVING COUNT(*) > 2`
  );
  if (overLimit.length) {
    throw new Error(
      `Cannot enforce the two-parent limit until these student links are reviewed: ${JSON.stringify(overLimit)}`
    );
  }

  const hasParentSlot = await hasColumn('parent_students', 'parent_slot');
  if (!hasParentSlot) {
    await sequelize.query(
      "ALTER TABLE `parent_students` ADD COLUMN `parent_slot` ENUM('ONE','TWO') NULL"
    );
  }

  const [links] = await sequelize.query(
    'SELECT id, student_id FROM parent_students ORDER BY student_id ASC, id ASC'
  );
  const slotsByStudent = new Map();
  for (const link of links) {
    const nextSlot = (slotsByStudent.get(link.student_id) || 0) + 1;
    slotsByStudent.set(link.student_id, nextSlot);
    await sequelize.query(
      'UPDATE `parent_students` SET `parent_slot` = :parentSlot WHERE `id` = :id',
      { replacements: { parentSlot: nextSlot === 1 ? 'ONE' : 'TWO', id: link.id } }
    );
  }

  await sequelize.query(
    "ALTER TABLE `parent_students` MODIFY COLUMN `parent_slot` ENUM('ONE','TWO') NOT NULL"
  );
  if (!(await hasUniqueIndex('parent_students', ['student_id', 'parent_slot']))) {
    await sequelize.query(
      'ALTER TABLE `parent_students` ADD UNIQUE INDEX `parent_students_student_slot_unique` (`student_id`, `parent_slot`)'
    );
  }
  console.log('Enforced at most two parent links per student.');
}

async function migrateParentPermission() {
  const [permission] = await Permission.findOrCreate({
    where: { code: 'parents.manage' },
    defaults: {
      code: 'parents.manage',
      module: 'admin',
      description: 'Create parent accounts and link parents to students',
    },
  });
  const roles = await Role.findAll({
    where: { slug: ['admin', 'academic_chair', 'class_teacher'] },
  });

  for (const role of roles) {
    await RolePermission.findOrCreate({
      where: { role_id: role.id, permission_id: permission.id },
      defaults: { role_id: role.id, permission_id: permission.id },
    });
  }
  console.log('Granted parents.manage to admin, academic chair, and class teacher roles.');
}

async function migrate() {
  try {
    await migrateStaffNumber();
    await migrateParentSlots();
    await migrateParentPermission();
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to migrate parent management and staff numbers:', error);
  process.exitCode = 1;
});
