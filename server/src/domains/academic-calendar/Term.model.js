const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const Term = sequelize.define(
  'terms',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
    term_number: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(50), allowNull: false },
    start_date: { type: DataTypes.DATEONLY, allowNull: false },
    end_date: { type: DataTypes.DATEONLY, allowNull: false },
    is_current: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    is_manually_current: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    status: {
      type: DataTypes.ENUM('OPEN', 'CLOSED'),
      allowNull: false,
      defaultValue: 'OPEN',
    },
  },
  {
    indexes: [
      { unique: true, fields: ['academic_year_id', 'term_number'] },
      { fields: ['is_current'] },
    ],
  }
);

module.exports = Term;
