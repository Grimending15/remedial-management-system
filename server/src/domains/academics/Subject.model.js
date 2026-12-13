const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const Subject = sequelize.define('subjects', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(100), allowNull: false },
  section_id: { type: DataTypes.INTEGER, allowNull: true },
});

module.exports = Subject;
