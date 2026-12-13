const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const RemedialPayment = sequelize.define(
  'remedial_payments',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
    term_id: { type: DataTypes.INTEGER, allowNull: false },
    student_id: { type: DataTypes.INTEGER, allowNull: false },
    amount_paid_kes: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    payment_method: {
      type: DataTypes.ENUM('MPESA', 'BANK', 'CASH'),
      allowNull: false,
      defaultValue: 'MPESA',
    },
    reference_code: { type: DataTypes.STRING(60), allowNull: false, unique: true },
    paid_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    recorded_by: { type: DataTypes.INTEGER, allowNull: false },
  },
  {
    indexes: [{ fields: ['academic_year_id', 'term_id', 'student_id'] }],
  }
);

module.exports = RemedialPayment;
