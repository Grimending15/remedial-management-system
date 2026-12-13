const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const Role = sequelize.define('roles', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  slug: {
    type: DataTypes.ENUM(
      'superadmin',
      'admin',
      'remedial_clerk',
      'academic_chair',
      'panel_head',
      'class_teacher',
      'teacher',
      'parent'
    ),
    allowNull: false,
    unique: true,
  },
  name: { type: DataTypes.STRING(80), allowNull: false },
  hierarchy_rank: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 10 },
  description: { type: DataTypes.STRING(255), allowNull: true },
});

module.exports = Role;
