const { sequelize } = require('../../config/db');

// Comprehensive indexes for hot filter/sort paths across all domains
async function addIndexIfMissing(queryInterface, table, fields, name) {
  const indexes = await queryInterface.showIndex(table);
  if (indexes.some((index) => index.name === name)) return;
  await queryInterface.addIndex(table, fields, { name });
  console.log(`Added ${name} on ${table}`);
}

async function migrate() {
  try {
    const queryInterface = sequelize.getQueryInterface();

    // --- Auth & RBAC scopes ---
    await Promise.all([
      // User sections
      addIndexIfMissing(queryInterface, 'user_sections', ['user_id', 'section_id'], 'idx_user_sections_user_section'),
      addIndexIfMissing(queryInterface, 'user_sections', ['section_id'], 'idx_user_sections_section'),

      // User roles
      addIndexIfMissing(queryInterface, 'user_roles', ['user_id', 'role_id'], 'idx_user_roles_user_role'),
      addIndexIfMissing(queryInterface, 'user_roles', ['role_id'], 'idx_user_roles_role'),

      // User permission overrides
      addIndexIfMissing(queryInterface, 'user_permission_overrides', ['user_id', 'permission_id'], 'idx_user_perm_overrides_user_perm'),
      addIndexIfMissing(queryInterface, 'user_permission_overrides', ['permission_id'], 'idx_user_perm_overrides_perm'),

      // Academic chair assignments
      addIndexIfMissing(queryInterface, 'academic_chair_assignments', ['user_id', 'section_id', 'grade_level_id'], 'idx_academic_chair_user_section_grade'),
      addIndexIfMissing(queryInterface, 'academic_chair_assignments', ['section_id', 'grade_level_id'], 'idx_academic_chair_section_grade'),

      // Panel head assignments
      addIndexIfMissing(queryInterface, 'panel_head_assignments', ['user_id', 'section_id', 'subject_id', 'academic_year_id'], 'idx_panel_head_user_section_subject_year'),
      addIndexIfMissing(queryInterface, 'panel_head_assignments', ['section_id', 'subject_id', 'academic_year_id'], 'idx_panel_head_section_subject_year'),

      // Class teacher assignments
      addIndexIfMissing(queryInterface, 'class_teacher_assignments', ['user_id', 'section_id', 'grade_level_id', 'stream_id', 'academic_year_id'], 'idx_class_teacher_user_section_grade_stream_year'),
      addIndexIfMissing(queryInterface, 'class_teacher_assignments', ['section_id', 'grade_level_id', 'stream_id', 'academic_year_id'], 'idx_class_teacher_section_grade_stream_year'),

      // Teacher subject assignments
      addIndexIfMissing(queryInterface, 'teacher_subject_assignments', ['teacher_id', 'section_id', 'subject_id', 'stream_id', 'academic_year_id', 'term_id'], 'idx_teacher_subject_teacher_section_subject_stream_year_term'),
      addIndexIfMissing(queryInterface, 'teacher_subject_assignments', ['section_id', 'subject_id', 'stream_id', 'academic_year_id', 'term_id'], 'idx_teacher_subject_section_subject_stream_year_term'),
      addIndexIfMissing(queryInterface, 'teacher_subject_assignments', ['teacher_id', 'academic_year_id', 'term_id'], 'idx_teacher_subject_teacher_year_term'),
    ]);

    // --- Timetable & Lessons ---
    await Promise.all([
      // Timetable slots (conflict checks, teacher timetables, student timetables)
      addIndexIfMissing(queryInterface, 'timetable_slots', ['teacher_id', 'term_id', 'academic_year_id', 'section_id'], 'idx_slot_teacher_term_year_section'),
      addIndexIfMissing(queryInterface, 'timetable_slots', ['section_id', 'grade_level_id', 'day_of_week'], 'idx_slot_section_grade_day'),
      addIndexIfMissing(queryInterface, 'timetable_slots', ['section_id', 'academic_year_id', 'term_id'], 'idx_slot_section_year_term'),
      addIndexIfMissing(queryInterface, 'timetable_slots', ['teacher_id', 'academic_year_id', 'term_id', 'day_of_week'], 'idx_slot_teacher_year_term_day'),
      addIndexIfMissing(queryInterface, 'timetable_slots', ['subject_id', 'section_id', 'term_id'], 'idx_slot_subject_section_term'),

      // Timetable sessions
      addIndexIfMissing(queryInterface, 'timetable_sessions', ['section_id', 'grade_level_id', 'academic_year_id', 'term_id'], 'idx_session_section_grade_year_term'),
      addIndexIfMissing(queryInterface, 'timetable_sessions', ['section_id', 'academic_year_id', 'term_id', 'day_of_week'], 'idx_session_section_year_term_day'),

      // Lesson templates
      addIndexIfMissing(queryInterface, 'lesson_templates', ['session_id'], 'idx_lesson_template_session'),

      // Lesson status records
      addIndexIfMissing(queryInterface, 'lesson_status_records', ['timetable_slot_id', 'scheduled_date'], 'idx_lesson_status_slot_date'),
      addIndexIfMissing(queryInterface, 'lesson_status_records', ['recorded_by', 'scheduled_date'], 'idx_lesson_status_recorded_by_date'),

      // Lesson attendance
      addIndexIfMissing(queryInterface, 'lesson_attendance', ['timetable_slot_id', 'student_id', 'academic_year_id', 'term_id'], 'idx_attendance_slot_student_year_term'),
      addIndexIfMissing(queryInterface, 'lesson_attendance', ['student_id', 'academic_year_id', 'term_id', 'attendance_date'], 'idx_attendance_student_year_term_date'),
      addIndexIfMissing(queryInterface, 'lesson_attendance', ['marked_by', 'attendance_date'], 'idx_attendance_marked_by_date'),
    ]);

    // --- Learners & Enrollments ---
    await Promise.all([
      // Student enrollments (heavy queries in learnersService)
      addIndexIfMissing(queryInterface, 'student_enrollments', ['student_id', 'academic_year_id', 'term_id', 'section_id', 'grade_level_id', 'stream_id'], 'idx_enrollment_student_year_term_section_grade_stream'),
      addIndexIfMissing(queryInterface, 'student_enrollments', ['section_id', 'grade_level_id', 'stream_id', 'academic_year_id', 'term_id', 'enrollment_status'], 'idx_enrollment_section_grade_stream_year_term_status'),
      addIndexIfMissing(queryInterface, 'student_enrollments', ['academic_year_id', 'term_id', 'section_id', 'enrollment_status'], 'idx_enrollment_year_term_section_status'),
      addIndexIfMissing(queryInterface, 'student_enrollments', ['grade_level_id', 'stream_id', 'academic_year_id', 'term_id'], 'idx_enrollment_grade_stream_year_term'),

      // Parent-student links
      addIndexIfMissing(queryInterface, 'parent_students', ['parent_id', 'student_id'], 'idx_parent_student_parent_student'),
      addIndexIfMissing(queryInterface, 'parent_students', ['student_id'], 'idx_parent_student_student'),
    ]);

    // --- Remedial Fees & Payments ---
    await Promise.all([
      addIndexIfMissing(queryInterface, 'remedial_payments', ['student_id', 'academic_year_id', 'term_id'], 'idx_payment_student_year_term'),
      addIndexIfMissing(queryInterface, 'remedial_payments', ['academic_year_id', 'term_id', 'paid_at'], 'idx_payment_year_term_date'),
      addIndexIfMissing(queryInterface, 'remedial_payments', ['recorded_by', 'paid_at'], 'idx_payment_recorded_by_date'),

      addIndexIfMissing(queryInterface, 'remedial_fee_structures', ['section_id', 'grade_level_id', 'academic_year_id', 'term_id'], 'idx_fee_structure_section_grade_year_term'),
    ]);

    // --- Academic Calendar ---
    await Promise.all([
      addIndexIfMissing(queryInterface, 'academic_years', ['is_current'], 'idx_academic_year_current'),
      addIndexIfMissing(queryInterface, 'terms', ['academic_year_id', 'is_current'], 'idx_term_year_current'),
      addIndexIfMissing(queryInterface, 'terms', ['start_date', 'end_date'], 'idx_term_dates'),
    ]);

    // --- Sections & Academics ---
    await Promise.all([
      addIndexIfMissing(queryInterface, 'grade_levels', ['section_id', 'grade_number'], 'idx_grade_level_section_number'),
      addIndexIfMissing(queryInterface, 'streams', ['grade_level_id', 'section_id'], 'idx_stream_grade_section'),
      addIndexIfMissing(queryInterface, 'subjects', ['section_id'], 'idx_subject_section'),
    ]);

    // --- Notifications ---
    await Promise.all([
      addIndexIfMissing(queryInterface, 'teacher_notifications', ['user_id', 'is_read', 'created_at'], 'idx_notification_user_read_date'),
    ]);

    console.log('All performance indexes added successfully.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to add performance indexes:', error);
  process.exitCode = 1;
});