const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const ParentStudent = sequelize.define(
  'parent_students',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    parent_id: { type: DataTypes.INTEGER, allowNull: false },
    student_id: { type: DataTypes.INTEGER, allowNull: false },
    parent_slot: {
      type: DataTypes.ENUM('ONE', 'TWO'),
      allowNull: false,
    },
    relationship: {
      type: DataTypes.ENUM('MOTHER', 'FATHER', 'GUARDIAN'),
      allowNull: false,
    },
  },
  {
    indexes: [
      { unique: true, fields: ['parent_id', 'student_id'] },
      { unique: true, fields: ['student_id', 'parent_slot'] },
    ],
  }
);

module.exports = ParentStudent;
