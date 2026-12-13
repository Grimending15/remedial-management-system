require('dotenv').config();
const { sequelize } = require('../../config/db');

const assignmentIndexes = [
  {
    table: 'academic_chair_assignments',
    columns: ['user_id', 'grade_level_id'],
  },
];

async function findDuplicates(table, column) {
  const [rows] = await sequelize.query(
    `SELECT \`${column}\` AS assignment_value, COUNT(*) AS assignment_count
     FROM \`${table}\`
     GROUP BY \`${column}\`
     HAVING COUNT(*) > 1`
  );
  return rows;
}

async function hasUniqueIndex(table, column) {
  const [indexes] = await sequelize.query(`SHOW INDEX FROM \`${table}\``);
  const groupedIndexes = new Map();
  for (const index of indexes) {
    if (Number(index.Non_unique) !== 0 || index.Key_name === 'PRIMARY') continue;
    const fields = groupedIndexes.get(index.Key_name) || [];
    fields[Number(index.Seq_in_index) - 1] = index.Column_name;
    groupedIndexes.set(index.Key_name, fields);
  }
  return [...groupedIndexes.values()].some(
    (fields) => fields.length === 1 && fields[0] === column
  );
}

async function migrate() {
  try {
    const conflicts = [];
    for (const { table, columns } of assignmentIndexes) {
      for (const column of columns) {
        const duplicates = await findDuplicates(table, column);
        if (duplicates.length) {
          const values = duplicates
            .map((row) => `${row.assignment_value} (${row.assignment_count} assignments)`)
            .join(', ');
          conflicts.push(`${table}.${column}: ${values}`);
        }
      }
    }
    if (conflicts.length) {
      throw new Error(
        `Cannot enforce one-to-one staff assignments until existing duplicates are resolved: ${conflicts.join('; ')}.`
      );
    }

    for (const { table, columns } of assignmentIndexes) {
      for (const column of columns) {
        if (await hasUniqueIndex(table, column)) continue;
        const indexName = `${table}_${column}_unique`;
        await sequelize.query(
          `ALTER TABLE \`${table}\` ADD UNIQUE INDEX \`${indexName}\` (\`${column}\`)`
        );
        console.log(`Added unique index ${indexName}.`);
      }
    }
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to enforce unique staff assignments:', error);
  process.exitCode = 1;
});
