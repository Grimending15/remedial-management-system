const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const ClassTeacherAssignment = sequelize.define(
  'class_teacher_assignments',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    grade_level_id: { type: DataTypes.INTEGER, allowNull: false },
    stream_id: { type: DataTypes.INTEGER, allowNull: false },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: true },
  },
  {
    indexes: [
      { unique: true, fields: ['user_id', 'academic_year_id'], name: 'uniq_class_teacher_year_user' },
      { unique: true, fields: ['stream_id', 'academic_year_id'], name: 'uniq_class_teacher_year_stream' },
    ],
  }
);

module.exports = ClassTeacherAssignment;
