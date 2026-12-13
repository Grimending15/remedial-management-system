const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const LessonStatusRecord = sequelize.define(
  'lesson_status_records',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    timetable_slot_id: { type: DataTypes.INTEGER, allowNull: false },
    scheduled_date: { type: DataTypes.DATEONLY, allowNull: false },
    status: {
      type: DataTypes.ENUM('ATTENDED', 'MISSED', 'MAKEUP'),
      allowNull: false,
    },
    makeup_for_id: { type: DataTypes.INTEGER, allowNull: true },
    recorded_by: { type: DataTypes.INTEGER, allowNull: false },
    notes: { type: DataTypes.STRING(255), allowNull: true },
  },
  {
    indexes: [
      { unique: true, fields: ['timetable_slot_id', 'scheduled_date'], name: 'uniq_lesson_status_date' },
      { fields: ['scheduled_date', 'status'] },
    ],
  }
);

module.exports = LessonStatusRecord;
