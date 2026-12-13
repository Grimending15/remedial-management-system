require('dotenv').config();
const { sequelize, Sequelize } = require('../../config/db');

async function ensureColumn(queryInterface, tableName, columnName, definition) {
  const columns = await queryInterface.describeTable(tableName);
  if (!columns[columnName]) {
    await queryInterface.addColumn(tableName, columnName, definition);
  }
}

async function ensureIndex(queryInterface, tableName, fields, name, unique = false) {
  const indexes = await queryInterface.showIndex(tableName);
  const existing = indexes.find((index) => index.name === name);
  const sameFields = existing &&
    existing.fields.map((field) => field.attribute).join(',') === fields.join(',');
  if (existing && (Boolean(existing.unique) !== unique || !sameFields)) {
    await queryInterface.removeIndex(tableName, name);
  } else if (existing && sameFields) {
    return;
  }
  await queryInterface.addIndex(tableName, fields, { name, unique });
}

async function grantPermission(code, module, description, roleSlugs) {
  await sequelize.query(
    `INSERT INTO permissions (code, module, description)
     VALUES (:code, :module, :description)
     ON DUPLICATE KEY UPDATE module = VALUES(module), description = VALUES(description)`,
    { replacements: { code, module, description } }
  );
  const [[permission]] = await sequelize.query(
    'SELECT id FROM permissions WHERE code = :code',
    { replacements: { code } }
  );
  for (const slug of roleSlugs) {
    const [[role]] = await sequelize.query(
      'SELECT id FROM roles WHERE slug = :slug',
      { replacements: { slug } }
    );
    if (!role) continue;
    await sequelize.query(
      `INSERT IGNORE INTO role_permissions (role_id, permission_id)
       VALUES (:roleId, :permissionId)`,
      { replacements: { roleId: role.id, permissionId: permission.id } }
    );
  }
}

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  try {
    await ensureColumn(queryInterface, 'timetable_sessions', 'stream_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    const sessionIndexes = await queryInterface.showIndex('timetable_sessions');
    const legacyUniqueIndex = sessionIndexes.find((index) =>
      index.name === 'uniq_grade_session_period' ||
      (index.unique && index.fields.map((field) => field.attribute).join(',') ===
        'academic_year_id,term_id,grade_level_id,day_of_week,start_time,end_time')
    );
    if (legacyUniqueIndex) {
      await queryInterface.removeIndex('timetable_sessions', legacyUniqueIndex.name);
    }
    await ensureIndex(
      queryInterface,
      'timetable_sessions',
      ['academic_year_id', 'term_id', 'grade_level_id', 'stream_id', 'day_of_week', 'start_time', 'end_time'],
      'uniq_stream_session_period',
      true
    );
    await ensureIndex(
      queryInterface,
      'timetable_sessions',
      ['stream_id', 'academic_year_id', 'term_id'],
      'idx_timetable_session_stream_year_term'
    );

    await sequelize.query(
      `UPDATE timetable_sessions sessions
       JOIN (
         SELECT slots.session_id, MIN(slots.stream_id) AS stream_id,
           MIN(streams.grade_level_id) AS grade_level_id
         FROM timetable_slots slots
         JOIN streams ON streams.id = slots.stream_id
         GROUP BY slots.session_id
         HAVING COUNT(DISTINCT slots.stream_id) = 1
           AND COUNT(DISTINCT streams.grade_level_id) = 1
       ) scoped ON scoped.session_id = sessions.id
         AND scoped.grade_level_id = sessions.grade_level_id
       SET sessions.stream_id = scoped.stream_id
       WHERE sessions.stream_id IS NULL AND sessions.schedule_type = 'STREAM'`
    );

    const tables = await queryInterface.showAllTables();
    if (!tables.some((table) => String(table).toLowerCase() === 'teacher_notifications')) {
      await queryInterface.createTable('teacher_notifications', {
        id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true, allowNull: false },
        user_id: { type: Sequelize.INTEGER, allowNull: false },
        notification_type: { type: Sequelize.STRING(40), allowNull: false },
        message: { type: Sequelize.STRING(500), allowNull: false },
        metadata: { type: Sequelize.JSON, allowNull: true },
        read_at: { type: Sequelize.DATE, allowNull: true },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
      });
    }
    await ensureIndex(
      queryInterface,
      'teacher_notifications',
      ['user_id', 'created_at'],
      'idx_teacher_notifications_user_created'
    );
    await ensureIndex(
      queryInterface,
      'teacher_notifications',
      ['user_id', 'read_at'],
      'idx_teacher_notifications_user_read'
    );

    await grantPermission(
      'lessons.manage',
      'remedial',
      'Create and manage stream-specific timetable schedules and lesson assignments',
      ['academic_chair']
    );
    await grantPermission(
      'teacher_subjects.view',
      'academics',
      'View teacher-to-subject assignments in assigned streams',
      ['academic_chair']
    );
    await grantPermission(
      'teacher_subjects.manage',
      'academics',
      'Assign teachers to subjects in assigned streams',
      ['academic_chair']
    );

    console.log('Stream-scoped timetable and teacher notifications are ready.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to set up stream-scoped timetables:', error);
  process.exitCode = 1;
});
