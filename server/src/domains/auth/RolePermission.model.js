const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const RolePermission = sequelize.define(
  'role_permissions',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    role_id: { type: DataTypes.INTEGER, allowNull: false },
    permission_id: { type: DataTypes.INTEGER, allowNull: false },
  },
  {
    indexes: [{ unique: true, fields: ['role_id', 'permission_id'] }],
  }
);

module.exports = RolePermission;
