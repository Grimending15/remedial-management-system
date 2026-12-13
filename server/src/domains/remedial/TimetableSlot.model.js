const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const TimetableSlot = sequelize.define(
  'timetable_slots',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
    term_id: { type: DataTypes.INTEGER, allowNull: false },
    session_id: { type: DataTypes.INTEGER, allowNull: true },
    lesson_template_id: { type: DataTypes.INTEGER, allowNull: true },
    lesson_name: { type: DataTypes.STRING(120), allowNull: true },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    grade_level_id: { type: DataTypes.INTEGER, allowNull: false },
    stream_id: { type: DataTypes.INTEGER, allowNull: true },
    subject_id: { type: DataTypes.INTEGER, allowNull: true },
    period_id: { type: DataTypes.INTEGER, allowNull: true },
    teacher_id: { type: DataTypes.INTEGER, allowNull: true },
    day_of_week: {
      type: DataTypes.ENUM('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'),
      allowNull: false,
    },
  },
  {
    indexes: [
      { fields: ['academic_year_id', 'term_id', 'section_id'] },
      { fields: ['teacher_id', 'academic_year_id'] },
      { fields: ['stream_id', 'subject_id'] },
    ],
  }
);

module.exports = TimetableSlot;
