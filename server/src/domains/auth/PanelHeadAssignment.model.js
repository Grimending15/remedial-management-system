const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const PanelHeadAssignment = sequelize.define(
  'panel_head_assignments',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    subject_id: { type: DataTypes.INTEGER, allowNull: false },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: true },
  },
  {
    indexes: [{ unique: true, fields: ['user_id', 'section_id', 'subject_id'] }],
  }
);

module.exports = PanelHeadAssignment;
