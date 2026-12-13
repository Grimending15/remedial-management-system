const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

// Remedial expense claims submitted by class teachers / academic chairs.
const RemedialClaim = sequelize.define('remedial_claims', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
  term_id: { type: DataTypes.INTEGER, allowNull: false },
  submitted_by: { type: DataTypes.INTEGER, allowNull: false },
  amount_kes: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  description: { type: DataTypes.STRING(255), allowNull: false },
  status: {
    type: DataTypes.ENUM('PENDING', 'APPROVED', 'REJECTED'),
    allowNull: false,
    defaultValue: 'PENDING',
  },
}, {
  indexes: [
    { fields: ['submitted_by', 'academic_year_id', 'term_id'] },
    { fields: ['academic_year_id', 'term_id', 'status'] },
  ],
});

module.exports = RemedialClaim;
