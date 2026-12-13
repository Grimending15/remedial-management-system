const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const UserPermissionOverride = sequelize.define(
  'user_permission_overrides',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    permission_id: { type: DataTypes.INTEGER, allowNull: false },
    effect: {
      type: DataTypes.ENUM('ALLOW', 'DENY'),
      allowNull: false,
    },
    reason: { type: DataTypes.STRING(255), allowNull: true },
  },
  {
    indexes: [{ unique: true, fields: ['user_id', 'permission_id'] }],
  }
);

module.exports = UserPermissionOverride;
