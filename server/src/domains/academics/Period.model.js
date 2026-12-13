const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const Period = sequelize.define('periods', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING(80), allowNull: false },
  start_time: { type: DataTypes.TIME, allowNull: false },
  end_time: { type: DataTypes.TIME, allowNull: false },
  order_index: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
});

module.exports = Period;
