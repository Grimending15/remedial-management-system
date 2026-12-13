const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const TeacherSubjectAssignment = sequelize.define(
  'teacher_subject_assignments',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    teacher_id: { type: DataTypes.INTEGER, allowNull: false },
    subject_id: { type: DataTypes.INTEGER, allowNull: false },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    grade_level_id: { type: DataTypes.INTEGER, allowNull: true },
    stream_id: { type: DataTypes.INTEGER, allowNull: true },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
    term_id: { type: DataTypes.INTEGER, allowNull: false },
  },
  {
    indexes: [
      {
        fields: ['grade_level_id', 'subject_id', 'academic_year_id', 'term_id'],
        name: 'idx_teacher_subject_grade_year_term',
      },
      {
        fields: ['teacher_id', 'academic_year_id', 'term_id', 'subject_id'],
        name: 'idx_teacher_subject_teacher_year_term',
      },
    ],
  }
);

module.exports = TeacherSubjectAssignment;
