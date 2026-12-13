const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const TimetableSession = sequelize.define(
  'timetable_sessions',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
    term_id: { type: DataTypes.INTEGER, allowNull: false },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    grade_level_id: { type: DataTypes.INTEGER, allowNull: false },
    stream_id: { type: DataTypes.INTEGER, allowNull: true },
    period_id: { type: DataTypes.INTEGER, allowNull: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    start_time: { type: DataTypes.TIME, allowNull: false },
    end_time: { type: DataTypes.TIME, allowNull: false },
    day_of_week: {
      type: DataTypes.ENUM('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'),
      allowNull: false,
    },
    // Week within the term this lesson is tied to (1-based, Sunday-start
    // weeks auto-configured from the term dates). Null = recurring weekly
    // (legacy sessions created before week scoping).
    week_number: { type: DataTypes.INTEGER, allowNull: true },
    schedule_type: {
      type: DataTypes.ENUM('BLOCK', 'STREAM', 'CLASS'),
      allowNull: false,
      defaultValue: 'CLASS',
    },
  },
  {
    indexes: [
      {
        fields: ['academic_year_id', 'term_id', 'grade_level_id', 'day_of_week', 'start_time', 'end_time', 'schedule_type'],
        name: 'idx_class_session_period',
      },
      { fields: ['academic_year_id', 'term_id', 'section_id', 'grade_level_id'], name: 'idx_tt_session_year_term_section_grade' },
      { fields: ['day_of_week', 'start_time', 'end_time'], name: 'idx_tt_session_day_time' },
    ],
  }
);

module.exports = TimetableSession;
