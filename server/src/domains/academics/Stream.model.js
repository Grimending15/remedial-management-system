const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const Stream = sequelize.define(
  'streams',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    grade_level_id: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(60), allowNull: false },
    code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
  },
  {
    indexes: [{ unique: true, fields: ['grade_level_id', 'name'] }],
  }
);

module.exports = Stream;
