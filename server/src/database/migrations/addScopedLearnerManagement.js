const { sequelize, Permission, Role, RolePermission } = require('../../database/models');

async function migrate() {
  try {
    const permissions = await Promise.all([
      Permission.findOrCreate({
        where: { code: 'learners.manage' },
        defaults: {
          code: 'learners.manage',
          module: 'learners',
          description: 'Create, update, and delete student records',
        },
      }).then(([permission]) => permission),
      Permission.findOrCreate({
        where: { code: 'parents.manage' },
        defaults: {
          code: 'parents.manage',
          module: 'admin',
          description: 'Create parent accounts and link parents to students',
        },
      }).then(([permission]) => permission),
    ]);
    const roles = await Role.findAll({
      where: { slug: ['academic_chair', 'class_teacher'] },
    });

    for (const role of roles) {
      for (const permission of permissions) {
        await RolePermission.findOrCreate({
          where: { role_id: role.id, permission_id: permission.id },
          defaults: { role_id: role.id, permission_id: permission.id },
        });
      }
    }

    console.log('Granted scoped learner and parent management to academic chairs and class teachers.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to grant scoped learner management:', error);
  process.exitCode = 1;
});
