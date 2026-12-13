const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const GradeLevel = sequelize.define(
  'grade_levels',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    grade_number: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    name: { type: DataTypes.STRING(50), allowNull: false },
    is_exit_grade: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    // Classes like Grade 1 that do not attend remedial lessons still pay a
    // lower remedial-motivation fee instead of the schoolwide amount.
    attends_remedial: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    exit_type: {
      type: DataTypes.ENUM('NONE', 'GRADE_6_EXIT', 'GRADE_9_SENIOR_EXIT'),
      allowNull: false,
      defaultValue: 'NONE',
    },
  },
  {
    indexes: [{ fields: ['section_id'] }],
  }
);

module.exports = GradeLevel;
