const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const RemedialFeeStructure = sequelize.define(
  'remedial_fee_structures',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
    term_id: { type: DataTypes.INTEGER, allowNull: false },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    grade_level_id: { type: DataTypes.INTEGER, allowNull: false },
    amount_kes: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    description: { type: DataTypes.STRING(150), allowNull: true },
  },
  {
    indexes: [{ unique: true, fields: ['academic_year_id', 'term_id', 'grade_level_id'] }],
  }
);

module.exports = RemedialFeeStructure;
