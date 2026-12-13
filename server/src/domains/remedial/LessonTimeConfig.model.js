const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

// Admin-configured start/end times for Morning Preps and Evening Preps,
// per section (Primary and JSS run at different times).
// Non-admin users pick the prep name and the configured times are applied.
const LessonTimeConfig = sequelize.define('lesson_time_configs', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  lesson_name: { type: DataTypes.STRING(80), allowNull: false },
  section_id: { type: DataTypes.INTEGER, allowNull: false },
  start_time: { type: DataTypes.TIME, allowNull: false },
  end_time: { type: DataTypes.TIME, allowNull: false },
}, {
  indexes: [{ unique: true, fields: ['lesson_name', 'section_id'], name: 'uniq_lesson_time_section' }],
});

module.exports = LessonTimeConfig;
