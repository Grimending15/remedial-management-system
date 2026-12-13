const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const UserSection = sequelize.define(
  'user_sections',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
  },
  {
    indexes: [{ unique: true, fields: ['user_id', 'section_id'] }],
  }
);

module.exports = UserSection;
