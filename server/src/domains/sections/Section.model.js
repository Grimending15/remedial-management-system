const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const Section = sequelize.define('sections', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  code: {
    type: DataTypes.ENUM('PRIMARY', 'JSS'),
    allowNull: false,
    unique: true,
  },
  name: { type: DataTypes.STRING(80), allowNull: false },
  description: { type: DataTypes.STRING(255), allowNull: true },
});

module.exports = Section;
