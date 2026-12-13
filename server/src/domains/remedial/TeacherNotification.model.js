const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const TeacherNotification = sequelize.define(
  'teacher_notifications',
  {
    id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    notification_type: { type: DataTypes.STRING(40), allowNull: false },
    message: { type: DataTypes.STRING(500), allowNull: false },
    metadata: { type: DataTypes.JSON, allowNull: true },
    read_at: { type: DataTypes.DATE, allowNull: true },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    timestamps: false,
    indexes: [
      { fields: ['user_id', 'created_at'] },
      { fields: ['user_id', 'read_at'] },
    ],
  }
);

module.exports = TeacherNotification;
