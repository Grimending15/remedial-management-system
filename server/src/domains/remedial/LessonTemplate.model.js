const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const LessonTemplate = sequelize.define(
  'lesson_templates',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    session_id: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(120), allowNull: false },
  }
);

module.exports = LessonTemplate;
