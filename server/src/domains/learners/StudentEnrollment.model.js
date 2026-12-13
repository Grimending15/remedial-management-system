const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/db');

const StudentEnrollment = sequelize.define(
  'student_enrollments',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    student_id: { type: DataTypes.INTEGER, allowNull: false },
    academic_year_id: { type: DataTypes.INTEGER, allowNull: false },
    term_id: { type: DataTypes.INTEGER, allowNull: false },
    section_id: { type: DataTypes.INTEGER, allowNull: false },
    grade_level_id: { type: DataTypes.INTEGER, allowNull: false },
    stream_id: { type: DataTypes.INTEGER, allowNull: false },
    enrollment_status: {
      type: DataTypes.ENUM(
        'ACTIVE',
        'PROMOTED',
        'EXITED_GRADE_6',
        'RE_ENROLLED_AFTER_EXIT',
        'GRADUATED_SENIOR_SCHOOL',
        'EXITED'
      ),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    promoted_from_enrollment_id: { type: DataTypes.INTEGER, allowNull: true },
    remarks: { type: DataTypes.STRING(255), allowNull: true },
  },
  {
    indexes: [
      { unique: true, fields: ['student_id', 'academic_year_id', 'term_id'] },
      { fields: ['academic_year_id', 'term_id', 'section_id'] },
      { fields: ['grade_level_id', 'stream_id'] },
    ],
  }
);

module.exports = StudentEnrollment;
