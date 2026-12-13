const { sequelize } = require('../../config/db');

// The manual year-to-year sync marks students who left as 'EXITED', but the
// status enums never included that value, so the write failed. Add it.
async function migrate() {
  try {
    await sequelize.query(
      `ALTER TABLE students MODIFY current_status ENUM('ACTIVE','EXITED_GRADE_6','RE_ENROLLED_AFTER_EXIT','GRADUATED_SENIOR_SCHOOL','EXITED') NOT NULL DEFAULT 'ACTIVE'`
    );
    await sequelize.query(
      `ALTER TABLE student_enrollments MODIFY enrollment_status ENUM('ACTIVE','PROMOTED','EXITED_GRADE_6','RE_ENROLLED_AFTER_EXIT','GRADUATED_SENIOR_SCHOOL','EXITED') NOT NULL DEFAULT 'ACTIVE'`
    );
    console.log('Added EXITED learner status.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to add EXITED learner status:', error);
  process.exitCode = 1;
});
