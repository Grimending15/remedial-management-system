const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const AcademicYear = sequelize.define(
  'academic_years',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    year_number: { type: DataTypes.INTEGER, allowNull: false, unique: true },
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
    indexes: [{ fields: ['is_current'] }, { fields: ['status'] }],
  }
);

module.exports = AcademicYear;
