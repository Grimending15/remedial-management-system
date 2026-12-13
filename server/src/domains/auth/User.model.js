const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const User = sequelize.define(
  'users',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    user_type: {
      type: DataTypes.ENUM('STAFF', 'PARENT'),
      allowNull: false,
    },
    full_name: { type: DataTypes.STRING(120), allowNull: false },
    email: { type: DataTypes.STRING(150), allowNull: true, unique: true },
    phone: { type: DataTypes.STRING(30), allowNull: true, unique: true },
    staff_number: { type: DataTypes.STRING(40), allowNull: true, unique: true },
    gender: {
      type: DataTypes.ENUM('MALE', 'FEMALE'),
      allowNull: false,
      defaultValue: 'MALE',
    },
    password_hash: { type: DataTypes.STRING(255), allowNull: false },
    must_change_password: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  },
  {
    indexes: [
      { fields: ['user_type'] },
      { fields: ['is_active'] },
      { fields: ['user_type', 'is_active'] },
    ],
  }
);

module.exports = User;
