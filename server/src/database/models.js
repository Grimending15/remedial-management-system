const { sequelize } = require('../config/db');

const AcademicYear = require('../domains/academic-calendar/AcademicYear.model');
const Term = require('../domains/academic-calendar/Term.model');
const Section = require('../domains/sections/Section.model');
const GradeLevel = require('../domains/academics/GradeLevel.model');
const Stream = require('../domains/academics/Stream.model');
const Subject = require('../domains/academics/Subject.model');
const Period = require('../domains/academics/Period.model');

const User = require('../domains/auth/User.model');
const Role = require('../domains/auth/Role.model');
const Permission = require('../domains/auth/Permission.model');
const RolePermission = require('../domains/auth/RolePermission.model');
const UserRole = require('../domains/auth/UserRole.model');
const UserPermissionOverride = require('../domains/auth/UserPermissionOverride.model');
const UserSection = require('../domains/auth/UserSection.model');
const AcademicChairAssignment = require('../domains/auth/AcademicChairAssignment.model');
const PanelHeadAssignment = require('../domains/auth/PanelHeadAssignment.model');
const ClassTeacherAssignment = require('../domains/auth/ClassTeacherAssignment.model');
const TeacherSubjectAssignment = require('../domains/auth/TeacherSubjectAssignment.model');

const Student = require('../domains/learners/Student.model');
const StudentEnrollment = require('../domains/learners/StudentEnrollment.model');
const ParentStudent = require('../domains/learners/ParentStudent.model');

const TimetableSlot = require('../domains/remedial/TimetableSlot.model');
const TimetableSession = require('../domains/remedial/TimetableSession.model');
const LessonTemplate = require('../domains/remedial/LessonTemplate.model');
const LessonStatusRecord = require('../domains/remedial/LessonStatusRecord.model');
const LessonTimeConfig = require('../domains/remedial/LessonTimeConfig.model');
const LessonAttendance = require('../domains/remedial/LessonAttendance.model');
const TeacherNotification = require('../domains/remedial/TeacherNotification.model');
const RemedialFeeStructure = require('../domains/remedial/RemedialFeeStructure.model');
const RemedialPayment = require('../domains/remedial/RemedialPayment.model');
const RemedialClaim = require('../domains/remedial/RemedialClaim.model');

// Academic calendar
AcademicYear.hasMany(Term, { foreignKey: 'academic_year_id', as: 'terms' });
Term.belongsTo(AcademicYear, { foreignKey: 'academic_year_id', as: 'academicYear' });

// Sections & Academics
Section.hasMany(GradeLevel, { foreignKey: 'section_id', as: 'gradeLevels' });
GradeLevel.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });

GradeLevel.hasMany(Stream, { foreignKey: 'grade_level_id', as: 'streams' });
Stream.belongsTo(GradeLevel, { foreignKey: 'grade_level_id', as: 'gradeLevel' });

Section.hasMany(Subject, { foreignKey: 'section_id', as: 'subjects' });
Subject.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });

// Auth & RBAC
User.hasMany(UserRole, { foreignKey: 'user_id', as: 'userRoles' });
UserRole.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Role.hasMany(UserRole, { foreignKey: 'role_id', as: 'userRoles' });
UserRole.belongsTo(Role, { foreignKey: 'role_id', as: 'role' });

Role.hasMany(RolePermission, { foreignKey: 'role_id', as: 'rolePermissions' });
RolePermission.belongsTo(Role, { foreignKey: 'role_id', as: 'role' });
Permission.hasMany(RolePermission, { foreignKey: 'permission_id', as: 'rolePermissions' });
RolePermission.belongsTo(Permission, { foreignKey: 'permission_id', as: 'permission' });

User.hasMany(UserPermissionOverride, { foreignKey: 'user_id', as: 'permissionOverrides' });
UserPermissionOverride.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Permission.hasMany(UserPermissionOverride, { foreignKey: 'permission_id', as: 'userOverrides' });
UserPermissionOverride.belongsTo(Permission, { foreignKey: 'permission_id', as: 'permission' });

User.hasMany(UserSection, { foreignKey: 'user_id', as: 'userSections' });
UserSection.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Section.hasMany(UserSection, { foreignKey: 'section_id', as: 'userSections' });
UserSection.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });

// Relational Staff Scopes
User.hasMany(AcademicChairAssignment, { foreignKey: 'user_id', as: 'chairAssignments' });
AcademicChairAssignment.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
AcademicChairAssignment.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });
AcademicChairAssignment.belongsTo(GradeLevel, { foreignKey: 'grade_level_id', as: 'gradeLevel' });

User.hasMany(PanelHeadAssignment, { foreignKey: 'user_id', as: 'panelAssignments' });
PanelHeadAssignment.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
PanelHeadAssignment.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });
PanelHeadAssignment.belongsTo(Subject, { foreignKey: 'subject_id', as: 'subject' });

User.hasMany(ClassTeacherAssignment, { foreignKey: 'user_id', as: 'classTeacherAssignments' });
ClassTeacherAssignment.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
ClassTeacherAssignment.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });
ClassTeacherAssignment.belongsTo(GradeLevel, { foreignKey: 'grade_level_id', as: 'gradeLevel' });
ClassTeacherAssignment.belongsTo(Stream, { foreignKey: 'stream_id', as: 'stream' });
TeacherSubjectAssignment.belongsTo(User, { foreignKey: 'teacher_id', as: 'teacher' });
TeacherSubjectAssignment.belongsTo(Subject, { foreignKey: 'subject_id', as: 'subject' });
TeacherSubjectAssignment.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });
TeacherSubjectAssignment.belongsTo(GradeLevel, { foreignKey: 'grade_level_id', as: 'gradeLevel' });
TeacherSubjectAssignment.belongsTo(Stream, { foreignKey: 'stream_id', as: 'stream' });
TeacherSubjectAssignment.belongsTo(AcademicYear, { foreignKey: 'academic_year_id', as: 'academicYear' });
TeacherSubjectAssignment.belongsTo(Term, { foreignKey: 'term_id', as: 'term' });
User.hasMany(TeacherSubjectAssignment, { foreignKey: 'teacher_id', as: 'subjectAssignments' });

// Learners & Enrollments
Student.hasMany(StudentEnrollment, { foreignKey: 'student_id', as: 'enrollments' });
StudentEnrollment.belongsTo(Student, { foreignKey: 'student_id', as: 'student' });
StudentEnrollment.belongsTo(AcademicYear, { foreignKey: 'academic_year_id', as: 'academicYear' });
StudentEnrollment.belongsTo(Term, { foreignKey: 'term_id', as: 'term' });
StudentEnrollment.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });
StudentEnrollment.belongsTo(GradeLevel, { foreignKey: 'grade_level_id', as: 'gradeLevel' });
StudentEnrollment.belongsTo(Stream, { foreignKey: 'stream_id', as: 'stream' });

User.hasMany(ParentStudent, { foreignKey: 'parent_id', as: 'parentLinks' });
ParentStudent.belongsTo(User, { foreignKey: 'parent_id', as: 'parent' });
Student.hasMany(ParentStudent, { foreignKey: 'student_id', as: 'parentLinks' });
ParentStudent.belongsTo(Student, { foreignKey: 'student_id', as: 'student' });

// Remedial Timetable, Attendance & Fees
TimetableSession.belongsTo(AcademicYear, { foreignKey: 'academic_year_id', as: 'academicYear' });
TimetableSession.belongsTo(Term, { foreignKey: 'term_id', as: 'term' });
TimetableSession.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });
TimetableSession.belongsTo(GradeLevel, { foreignKey: 'grade_level_id', as: 'gradeLevel' });
TimetableSession.belongsTo(Stream, { foreignKey: 'stream_id', as: 'stream' });
TimetableSession.belongsTo(Period, { foreignKey: 'period_id', as: 'period' });
TimetableSession.hasMany(TimetableSlot, { foreignKey: 'session_id', as: 'lessons' });
TimetableSession.hasMany(LessonTemplate, { foreignKey: 'session_id', as: 'lessonPlans' });
LessonTemplate.belongsTo(TimetableSession, { foreignKey: 'session_id', as: 'session' });
LessonTemplate.hasMany(TimetableSlot, { foreignKey: 'lesson_template_id', as: 'assignments' });
TimetableSlot.belongsTo(LessonTemplate, { foreignKey: 'lesson_template_id', as: 'lessonTemplate' });
TimetableSlot.belongsTo(TimetableSession, { foreignKey: 'session_id', as: 'session' });
TimetableSlot.belongsTo(AcademicYear, { foreignKey: 'academic_year_id', as: 'academicYear' });
TimetableSlot.belongsTo(Term, { foreignKey: 'term_id', as: 'term' });
TimetableSlot.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });
TimetableSlot.belongsTo(GradeLevel, { foreignKey: 'grade_level_id', as: 'gradeLevel' });
TimetableSlot.belongsTo(Stream, { foreignKey: 'stream_id', as: 'stream' });
TimetableSlot.belongsTo(Subject, { foreignKey: 'subject_id', as: 'subject' });
TimetableSlot.belongsTo(Period, { foreignKey: 'period_id', as: 'period' });
TimetableSlot.belongsTo(User, { foreignKey: 'teacher_id', as: 'teacher' });
User.hasMany(TeacherNotification, { foreignKey: 'user_id', as: 'teacherNotifications' });
TeacherNotification.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
TimetableSlot.hasMany(LessonStatusRecord, { foreignKey: 'timetable_slot_id', as: 'statusRecords' });
LessonStatusRecord.belongsTo(TimetableSlot, { foreignKey: 'timetable_slot_id', as: 'lesson' });
LessonStatusRecord.belongsTo(User, { foreignKey: 'recorded_by', as: 'recordedByUser' });
LessonStatusRecord.belongsTo(LessonStatusRecord, { foreignKey: 'makeup_for_id', as: 'makeupFor' });
LessonStatusRecord.hasMany(LessonStatusRecord, { foreignKey: 'makeup_for_id', as: 'makeups' });
LessonTimeConfig.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });

LessonAttendance.belongsTo(AcademicYear, { foreignKey: 'academic_year_id', as: 'academicYear' });
LessonAttendance.belongsTo(Term, { foreignKey: 'term_id', as: 'term' });
LessonAttendance.belongsTo(TimetableSlot, { foreignKey: 'timetable_slot_id', as: 'timetableSlot' });
LessonAttendance.belongsTo(Student, { foreignKey: 'student_id', as: 'student' });
LessonAttendance.belongsTo(User, { foreignKey: 'marked_by', as: 'markedByUser' });
Student.hasMany(LessonAttendance, { foreignKey: 'student_id', as: 'attendances' });

RemedialFeeStructure.belongsTo(AcademicYear, { foreignKey: 'academic_year_id', as: 'academicYear' });
RemedialFeeStructure.belongsTo(Term, { foreignKey: 'term_id', as: 'term' });
RemedialFeeStructure.belongsTo(Section, { foreignKey: 'section_id', as: 'section' });
RemedialFeeStructure.belongsTo(GradeLevel, { foreignKey: 'grade_level_id', as: 'gradeLevel' });

RemedialPayment.belongsTo(AcademicYear, { foreignKey: 'academic_year_id', as: 'academicYear' });
RemedialPayment.belongsTo(Term, { foreignKey: 'term_id', as: 'term' });
RemedialPayment.belongsTo(Student, { foreignKey: 'student_id', as: 'student' });
RemedialPayment.belongsTo(User, { foreignKey: 'recorded_by', as: 'recordedByUser' });
RemedialClaim.belongsTo(User, { foreignKey: 'submitted_by', as: 'submittedBy' });
User.hasMany(RemedialClaim, { foreignKey: 'submitted_by', as: 'remedialClaims' });
Student.hasMany(RemedialPayment, { foreignKey: 'student_id', as: 'payments' });

module.exports = {
  sequelize,
  AcademicYear,
  Term,
  Section,
  GradeLevel,
  Stream,
  Subject,
  Period,
  User,
  Role,
  Permission,
  RolePermission,
  UserRole,
  UserPermissionOverride,
  UserSection,
  AcademicChairAssignment,
  PanelHeadAssignment,
  ClassTeacherAssignment,
  TeacherSubjectAssignment,
  Student,
  StudentEnrollment,
  ParentStudent,
  TimetableSlot,
  TimetableSession,
  LessonTemplate,
  LessonStatusRecord,
  LessonTimeConfig,
  LessonAttendance,
  TeacherNotification,
  RemedialFeeStructure,
  RemedialPayment,
  RemedialClaim,
};
