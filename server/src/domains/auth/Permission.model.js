const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const Permission = sequelize.define('permissions', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  code: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  module: { type: DataTypes.STRING(50), allowNull: false },
  description: { type: DataTypes.STRING(255), allowNull: true },
});

module.exports = Permission;
