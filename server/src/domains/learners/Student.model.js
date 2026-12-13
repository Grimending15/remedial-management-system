const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const Student = sequelize.define(
  'students',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    admission_number: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    full_name: { type: DataTypes.STRING(120), allowNull: false },
    gender: {
      type: DataTypes.ENUM('MALE'),
      allowNull: false,
      defaultValue: 'MALE',
    },
    current_status: {
      type: DataTypes.ENUM(
        'ACTIVE',
        'EXITED_GRADE_6',
        'RE_ENROLLED_AFTER_EXIT',
        'GRADUATED_SENIOR_SCHOOL',
        'EXITED'
      ),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    returned_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    notes: { type: DataTypes.TEXT, allowNull: true },
  },
  {
    indexes: [{ fields: ['current_status'] }],
  }
);

module.exports = Student;
