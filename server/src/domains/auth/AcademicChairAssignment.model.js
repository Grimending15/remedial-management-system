const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const AcademicChairAssignment = sequelize.define(
  'academic_chair_assignments',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    grade_level_id: { type: DataTypes.INTEGER, allowNull: false },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: true },
  },
  {
    indexes: [
      { unique: true, fields: ['user_id'] },
      { unique: true, fields: ['grade_level_id'] },
    ],
  }
);

module.exports = AcademicChairAssignment;
