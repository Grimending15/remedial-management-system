const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const LessonAttendance = sequelize.define(
  'lesson_attendance',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
    term_id: { type: DataTypes.INTEGER, allowNull: false },
    timetable_slot_id: { type: DataTypes.INTEGER, allowNull: false },
    student_id: { type: DataTypes.INTEGER, allowNull: false },
    attendance_date: { type: DataTypes.DATEONLY, allowNull: false },
    status: {
      type: DataTypes.ENUM('PRESENT', 'ABSENT', 'EXCUSED'),
      allowNull: false,
      defaultValue: 'PRESENT',
    },
    marked_by: { type: DataTypes.INTEGER, allowNull: false },
    remarks: { type: DataTypes.STRING(255), allowNull: true },
  },
  {
    indexes: [
      { unique: true, fields: ['timetable_slot_id', 'student_id', 'attendance_date'] },
      { fields: ['academic_year_id', 'term_id', 'student_id'] },
      { fields: ['academic_year_id', 'term_id', 'status'] },
    ],
  }
);

module.exports = LessonAttendance;
