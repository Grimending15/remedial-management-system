/*
 * FRESH full-system seed: wipes ALL data except the users table itself
 * (user accounts kept, their relations/assignments removed), restores
 * roles/permissions reference data, then seeds clean mock data for every
 * module: years/terms (incl. an event week with no lessons), grades 1-9,
 * streams, subjects, teachers/chairs/panel heads/clerk, students+parents,
 * week-scoped prep timetables, attendance, lesson statuses (incl. linked
 * make-up), fees/payments (incl. next-term rollover), claims, notifications.
 * Run: node seed-fresh.js   (from server/)
 */
const bcrypt = require('bcryptjs');
const {
  sequelize, Role, Permission, RolePermission, User, UserRole, UserSection,
  Section, GradeLevel, Stream, Subject,
  AcademicYear, Term, Period, TimetableSession, TimetableSlot,
  LessonAttendance, LessonStatusRecord, RemedialFeeStructure, RemedialPayment,
  RemedialClaim, TeacherNotification, ClassTeacherAssignment,
  AcademicChairAssignment, PanelHeadAssignment, TeacherSubjectAssignment,
  LessonTimeConfig,
} = require('./src/database/models');
const { saveLearner } = require('./src/domains/learners/learnersService');

const FIRST = ['Brian', 'Kevin', 'David', 'Samuel', 'Peter', 'John', 'James', 'Daniel', 'Michael', 'Stephen', 'Joseph', 'Francis', 'George', 'Paul', 'Antony', 'Dennis', 'Andrew', 'Moses', 'Emmanuel', 'Victor'];
const MID = ['Otieno', 'Kiprop', 'Kimani', 'Wafula', 'Mutiso', 'Maina', 'Kiptoo', 'Onyango', 'Wanjiru', 'Masika', 'Kariuki', 'Barasa', 'Kipngetich', 'Mutua', 'Wekesa', 'Kipkoech', 'Mulei', 'Odongo', 'Kipkemboi', 'Kamau'];
const LAST = ['Odhiambo', 'Ochieng', 'Bett', 'Mwangi', 'Barasa', 'Kyalo', 'Njoroge', 'Langat', 'Achieng', 'Rotich', 'Kamau', 'Wekesa', 'Nyandika', 'Korir', 'Nzomo', 'Nabwire', 'Githinji', 'Khisa', 'Chelimo', 'Mogire'];
const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
const EVENT_WEEK_2026_T3 = 11;

function computeTermWeeks(startDate, endDate) {
  const parse = (v) => new Date(`${String(v).slice(0, 10)}T00:00:00.000Z`);
  const fmt = (d) => d.toISOString().slice(0, 10);
  const start = parse(startDate);
  const end = parse(endDate);
  const firstSunday = new Date(start);
  firstSunday.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const weeks = [];
  let n = 1;
  for (let cursor = new Date(firstSunday); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
    const weekEnd = new Date(cursor);
    weekEnd.setUTCDate(cursor.getUTCDate() + 6);
    const clippedStart = cursor < start ? start : cursor;
    const clippedEnd = weekEnd > end ? end : weekEnd;
    weeks.push({ weekNumber: n, startDate: fmt(clippedStart), endDate: fmt(clippedEnd), weekStartDate: fmt(cursor), weekEndDate: fmt(weekEnd) });
    n += 1;
  }
  return weeks;
}

function dateForWeekDay(week, dayOfWeek) {
  const offsets = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
  const base = new Date(`${week.weekStartDate}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + offsets[dayOfWeek]);
  return base.toISOString().slice(0, 10);
}

async function ensureDemoUser({ email, fullName, staffNumber, phone, roleSlugs }) {
  let user = await User.findOne({ where: { email } });
  if (!user) {
    user = await User.create({
      user_type: 'STAFF', full_name: fullName, email, phone, staff_number: staffNumber,
      gender: 'MALE', password_hash: await bcrypt.hash(phone, 10), must_change_password: false, is_active: true,
    });
  }
  for (const slug of roleSlugs) {
    const role = await Role.findOne({ where: { slug } });
    // eslint-disable-next-line no-await-in-loop
    await UserRole.findOrCreate({ where: { user_id: user.id, role_id: role.id } });
  }
  return user;
}

(async () => {
  // ---- snapshot reference data (roles/permissions) before wiping ----
  const rolesSnapshot = await Role.findAll({ raw: true });
  const permissionsSnapshot = await Permission.findAll({ raw: true });
  const rolePermissionsSnapshot = await RolePermission.findAll({ raw: true });
  console.log('snapshot roles/permissions:', rolesSnapshot.length, permissionsSnapshot.length, rolePermissionsSnapshot.length);

  // ---- wipe everything except users ----
  const tables = (await sequelize.query(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> 'users'"
  ))[0].map((r) => r.name);
  await sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of tables) {
    // eslint-disable-next-line no-await-in-loop
    await sequelize.query(`TRUNCATE TABLE \`${table}\``);
  }
  await sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
  console.log('wiped tables:', tables.length, '(users kept)');

  // ---- restore reference data ----
  await Role.bulkCreate(rolesSnapshot.map((r) => ({ id: r.id, slug: r.slug, name: r.name, hierarchy_rank: r.hierarchy_rank, description: r.description })));
  await Permission.bulkCreate(permissionsSnapshot.map((p) => ({ id: p.id, code: p.code, module: p.module, description: p.description })));
  await RolePermission.bulkCreate(rolePermissionsSnapshot.map((rp) => ({ role_id: rp.role_id, permission_id: rp.permission_id })), { ignoreDuplicates: true });
  const roleBySlug = new Map((await Role.findAll({ raw: true })).map((r) => [r.slug, r]));

  // ---- sections ----
  const primary = await Section.create({ code: 'PRIMARY', name: 'Primary Section', description: 'Boys Primary School (Grades 1 - 6)' });
  const jss = await Section.create({ code: 'JSS', name: 'JSS Section', description: 'Boys Junior Secondary School (Grades 7 - 9)' });

  // ---- academic years & terms ----
  const year2025 = await AcademicYear.create({ year_number: 1, name: '2025', start_date: '2025-01-06', end_date: '2025-12-12', is_current: false, is_manually_current: false, status: 'CLOSED' });
  const year2026 = await AcademicYear.create({ year_number: 2, name: '2026', start_date: '2026-01-05', end_date: '2026-12-30', is_current: true, is_manually_current: false, status: 'OPEN' });
  const year2027 = await AcademicYear.create({ year_number: 3, name: '2027', start_date: '2027-01-04', end_date: '2027-12-17', is_current: false, is_manually_current: false, status: 'OPEN' });
  const mkTerm = (year, termNumber, name, start, end, current = false) => Term.create({
    academic_year_id: year.id, term_number: termNumber, name, start_date: start, end_date: end,
    is_current: current, is_manually_current: false, status: current ? 'OPEN' : (String(end) < '2026-12-11' ? 'CLOSED' : 'OPEN'),
  });
  await mkTerm(year2025, 1, 'Term 1', '2025-01-06', '2025-04-11');
  await mkTerm(year2025, 2, 'Term 2', '2025-04-28', '2025-08-01');
  const term2025T3 = await mkTerm(year2025, 3, 'Term 3', '2025-08-18', '2025-12-12');
  await mkTerm(year2026, 1, 'Term 1', '2026-01-05', '2026-04-10');
  await mkTerm(year2026, 2, 'Term 2', '2026-04-27', '2026-07-31');
  const term2026T3 = await mkTerm(year2026, 3, 'Term 3', '2026-08-06', '2026-12-30', true);
  const term2027T1 = await mkTerm(year2027, 1, 'Term 1', '2027-01-04', '2027-04-09');
  void term2025T3;

  // ---- grades 1-9 + streams (Grades 1-3 do not attend remedial) ----
  const grades = [];
  for (let gradeNumber = 1; gradeNumber <= 9; gradeNumber += 1) {
    const section = gradeNumber <= 6 ? primary : jss;
    const isExit = gradeNumber === 6 || gradeNumber === 9;
    // eslint-disable-next-line no-await-in-loop
    const grade = await GradeLevel.create({
      section_id: section.id,
      grade_number: gradeNumber,
      name: `Grade ${gradeNumber}`,
      is_exit_grade: isExit,
      exit_type: gradeNumber === 6 ? 'GRADE_6_EXIT' : gradeNumber === 9 ? 'GRADE_9_SENIOR_EXIT' : 'NONE',
      attends_remedial: gradeNumber >= 4,
    });
    const streams = [];
    for (const [name, code] of [['North', `${gradeNumber}N`], ['South', `${gradeNumber}S`]]) {
      // eslint-disable-next-line no-await-in-loop
      streams.push(await Stream.create({ grade_level_id: grade.id, name, code }));
    }
    grades.push({ grade, streams });
  }
  const allStreams = grades.flatMap(({ grade, streams }) => streams.map((stream) => ({ grade, stream })));

  // ---- subjects ----
  const subjectsBySection = new Map();
  const subjectDefs = [
    [primary, [['MATH-P', 'Mathematics'], ['ENG-P', 'English'], ['KIS-P', 'Kiswahili'], ['SCI-P', 'Science'], ['SST-P', 'Social Studies'], ['CRE-P', 'CRE']]],
    [jss, [['MATH-J', 'Mathematics'], ['ENG-J', 'English'], ['KIS-J', 'Kiswahili'], ['ISCI-J', 'Integrated Science'], ['SST-J', 'Social Studies'], ['CRE-J', 'CRE'], ['BUS-J', 'Business Studies']]],
  ];
  for (const [section, defs] of subjectDefs) {
    const list = [];
    for (const [code, name] of defs) {
      // eslint-disable-next-line no-await-in-loop
      list.push(await Subject.create({ code, name, section_id: section.id }));
    }
    subjectsBySection.set(section.id, list);
  }

  // ---- prep time configs per section (Primary and JSS differ) ----
  await LessonTimeConfig.sync();
  const prepConfigDefs = [
    [primary.id, 'Morning Preps', '07:00', '08:00'],
    [primary.id, 'Evening Preps', '16:00', '17:00'],
    [jss.id, 'Morning Preps', '06:30', '07:30'],
    [jss.id, 'Evening Preps', '18:00', '19:00'],
  ];
  for (const [sectionId, lessonName, startTime, endTime] of prepConfigDefs) {
    // eslint-disable-next-line no-await-in-loop
    await LessonTimeConfig.create({ lesson_name: lessonName, section_id: sectionId, start_time: startTime, end_time: endTime });
  }
  const prepConfigFor = (sectionId, name) => prepConfigDefs.find((d) => d[0] === sectionId && d[1] === name);

  // ---- teachers (one per stream), chairs (one per grade 4-9), clerk ----
  const teachers = [];
  for (let i = 0; i < allStreams.length; i += 1) {
    const fullName = `${FIRST[i % FIRST.length]} ${MID[(i * 3) % MID.length]} ${LAST[(i * 7) % LAST.length]}`;
    // eslint-disable-next-line no-await-in-loop
    const user = await ensureDemoUser({
      email: `demo.teach${i + 1}@example.com`,
      fullName: `${fullName} (Demo)`,
      staffNumber: `TCH-26${String(i + 1).padStart(3, '0')}`,
      phone: `0745${String(100000 + i * 137).slice(-6)}`,
      roleSlugs: ['teacher', 'class_teacher', 'remedial_clerk'],
    });
    teachers.push({ user, ...allStreams[i] });
    // eslint-disable-next-line no-await-in-loop
    await ClassTeacherAssignment.findOrCreate({
      where: { user_id: user.id, academic_year_id: year2026.id },
      defaults: { section_id: allStreams[i].grade.section_id, grade_level_id: allStreams[i].grade.id, stream_id: allStreams[i].stream.id, academic_year_id: year2026.id },
    }).catch(() => {});
  }
  const chairs = [];
  const chairGrades = grades;
  for (let i = 0; i < chairGrades.length; i += 1) {
    const { grade } = chairGrades[i];
    // eslint-disable-next-line no-await-in-loop
    const chair = await ensureDemoUser({
      email: `demo.chair${i + 1}@example.com`,
      fullName: `${FIRST[(i + 5) % FIRST.length]} ${LAST[(i * 3) % LAST.length]} (Demo Chair)`,
      staffNumber: `CHR-26${String(i + 1).padStart(3, '0')}`,
      phone: `0746${String(200000 + i * 149).slice(-6)}`,
      roleSlugs: ['academic_chair', 'teacher', 'panel_head', 'remedial_clerk'],
    });
    chairs.push({ user: chair, grade });
    // eslint-disable-next-line no-await-in-loop
    await AcademicChairAssignment.findOrCreate({
      where: { grade_level_id: grade.id },
      defaults: { user_id: chair.id, section_id: grade.section_id, academic_year_id: year2026.id },
    }).catch(() => {});
    // Chairs also lead Mathematics in their section as panel heads.
    const mathSubject = (subjectsBySection.get(grade.section_id) || []).find((s) => s.name === 'Mathematics');
    if (mathSubject) {
      // eslint-disable-next-line no-await-in-loop
      await PanelHeadAssignment.findOrCreate({
        where: { user_id: chair.id, section_id: grade.section_id, subject_id: mathSubject.id },
        defaults: { academic_year_id: year2026.id },
      }).catch(() => {});
    }
  }
  const clerk = await ensureDemoUser({
    email: 'demo.clerk@example.com',
    fullName: 'Demo Remedial Clerk',
    staffNumber: 'CLK-2601',
    phone: '0747000001',
    roleSlugs: ['remedial_clerk'],
  });
  await UserSection.bulkCreate([
    { user_id: clerk.id, section_id: primary.id },
    { user_id: clerk.id, section_id: jss.id },
  ], { ignoreDuplicates: true });
  for (const teacher of teachers) {
    // eslint-disable-next-line no-await-in-loop
    await UserSection.findOrCreate({ where: { user_id: teacher.user.id, section_id: teacher.grade.section_id } });
  }
  for (const chair of chairs) {
    // eslint-disable-next-line no-await-in-loop
    await UserSection.findOrCreate({ where: { user_id: chair.user.id, section_id: chair.grade.section_id } });
  }

  // Panel heads: one per subject per section, distinct teacher per subject
  // (a teacher can only head one subject).
  const panelDefs = [];
  for (const [sectionId, subjects] of subjectsBySection.entries()) {
    const section = sections.find((s) => s.id === sectionId);
    const sectionTeachers = teachers.filter((t) => t.grade.section_id === sectionId);
    const usedTeacherIds = new Set();
    for (const subject of subjects) {
      const teacher = sectionTeachers.find((t) => !usedTeacherIds.has(t.user.id));
      if (!teacher) break;
      usedTeacherIds.add(teacher.user.id);
      panelDefs.push({ teacher, subjectName: subject.name, section });
    }
  }
  for (const { teacher, subjectName, section } of panelDefs) {
    const subject = (subjectsBySection.get(section.id) || []).find((s) => s.name === subjectName);
    // eslint-disable-next-line no-await-in-loop
    await UserRole.findOrCreate({ where: { user_id: teacher.user.id, role_id: roleBySlug.get('panel_head').id } });
    if (subject) {
      // eslint-disable-next-line no-await-in-loop
      await PanelHeadAssignment.findOrCreate({
        where: { user_id: teacher.user.id, section_id: section.id, subject_id: subject.id },
        defaults: { academic_year_id: year2026.id },
      });
    }
  }

  // Existing account (Dalton) gets all test roles + both sections again.
  const dalton = await User.findOne({ order: [['id', 'ASC']] });
  if (dalton) {
    for (const slug of ['superadmin', 'admin', 'teacher', 'class_teacher', 'academic_chair', 'panel_head', 'remedial_clerk']) {
      // eslint-disable-next-line no-await-in-loop
      await UserRole.findOrCreate({ where: { user_id: dalton.id, role_id: roleBySlug.get(slug).id } });
    }
    await UserSection.bulkCreate([
      { user_id: dalton.id, section_id: primary.id },
      { user_id: dalton.id, section_id: jss.id },
    ], { ignoreDuplicates: true });
    await dalton.update({ must_change_password: false });
    // Panel-head links for the preserved account as well.
    for (const [section, subjectName] of [[jss, 'Mathematics'], [primary, 'English']]) {
      const subject = (subjectsBySection.get(section.id) || []).find((s) => s.name === subjectName);
      if (subject) {
        // eslint-disable-next-line no-await-in-loop
        await PanelHeadAssignment.findOrCreate({
          where: { user_id: dalton.id, section_id: section.id, subject_id: subject.id },
          defaults: { academic_year_id: year2026.id },
        }).catch(() => {});
      }
    }
  }

  // Teacher-subject assignments (each stream teacher: every subject of their section, for their stream).
  const tsaRows = [];
  for (const { user, grade, stream } of teachers) {
    for (const subject of (subjectsBySection.get(grade.section_id) || [])) {
      tsaRows.push({
        teacher_id: user.id, subject_id: subject.id, section_id: grade.section_id,
        grade_level_id: grade.id, stream_id: stream.id, academic_year_id: year2026.id, term_id: term2026T3.id,
      });
    }
  }
  await TeacherSubjectAssignment.bulkCreate(tsaRows, { ignoreDuplicates: true });

  // ---- students: 4 per stream, all 18 streams (72 students) ----
  const usedNames = new Set();
  let studentCounter = 0;
  const enrolledStudents = [];
  for (const { grade, stream } of allStreams) {
    for (let s = 0; s < 4; s += 1) {
      studentCounter += 1;
      let fullName = `${FIRST[(studentCounter * 3) % FIRST.length]} ${MID[(studentCounter * 5) % MID.length]} ${LAST[(studentCounter * 11) % LAST.length]}`;
      let suffix = 2;
      while (usedNames.has(fullName)) { fullName = `${fullName} ${suffix}`; suffix += 1; }
      usedNames.add(fullName);
      const admissionNumber = `DEMO26-${String(studentCounter).padStart(3, '0')}`;
      const motherName = `${['Mary', 'Grace', 'Jane', 'Susan', 'Margaret', 'Esther', 'Lucy', 'Faith', 'Rose', 'Beatrice'][studentCounter % 10]} ${LAST[studentCounter % LAST.length]}`;
      const parents = [{
        fullName: motherName,
        email: `demo26.parent${studentCounter}@example.com`,
        phone: `0755${String(300000 + studentCounter * 173).slice(-6)}`,
        relationship: 'MOTHER',
      }];
      if (studentCounter % 3 === 0) {
        parents.push({
          fullName: `${FIRST[(studentCounter + 2) % FIRST.length]} ${LAST[(studentCounter * 2) % LAST.length]}`,
          email: `demo26.father${studentCounter}@example.com`,
          phone: `0756${String(400000 + studentCounter * 181).slice(-6)}`,
          relationship: 'FATHER',
        });
      }
      // eslint-disable-next-line no-await-in-loop
      const created = await saveLearner({
        admissionNumber,
        fullName,
        notes: 'Seeded fresh mock student',
        enrollment: { academicYearId: year2026.id, termId: term2026T3.id, gradeLevelId: grade.id, streamId: stream.id },
        parents,
        authScope: { isUnrestricted: true },
        activeRole: 'superadmin',
      });
      const studentId = created.id || created.student_id;
      enrolledStudents.push({ studentId, grade, stream });
    }
  }
  console.log('students seeded:', enrolledStudents.length);

  // ---- fees + payments ----
  for (const { grade } of grades) {
    // eslint-disable-next-line no-await-in-loop
    await RemedialFeeStructure.upsert({
      academic_year_id: year2026.id,
      term_id: term2026T3.id,
      section_id: grade.section_id,
      grade_level_id: grade.id,
      amount_kes: 5000,
      description: 'Seeded schoolwide remedial fee',
    }, { conflictFields: ['academic_year_id', 'term_id', 'grade_level_id'] });
  }
  // Next term fee too (for rollover demo).
  for (const { grade } of grades) {
    // eslint-disable-next-line no-await-in-loop
    await RemedialFeeStructure.upsert({
      academic_year_id: year2027.id,
      term_id: term2027T1.id,
      section_id: grade.section_id,
      grade_level_id: grade.id,
      amount_kes: 5000,
      description: 'Seeded next-term remedial fee',
    }, { conflictFields: ['academic_year_id', 'term_id', 'grade_level_id'] });
  }
  const paymentRows = [];
  enrolledStudents.forEach((entry, index) => {
    const fee = entry.grade.attends_remedial ? 5000 : 1000;
    const pattern = index % 5;
    const amount = pattern === 0 ? fee : pattern === 1 ? Math.round(fee * 0.4) : pattern === 2 ? Math.round(fee * 0.7) : pattern === 3 ? 0 : Math.round(fee * 0.1);
    if (amount > 0) {
      paymentRows.push({
        academic_year_id: year2026.id,
        term_id: term2026T3.id,
        student_id: entry.studentId,
        amount_paid_kes: amount,
        payment_method: 'CASH',
        reference_code: `DEMO-PAY-${entry.studentId}`,
        paid_at: new Date(),
        recorded_by: clerk.id,
      });
    }
  });
  await RemedialPayment.bulkCreate(paymentRows, { ignoreDuplicates: true });
  // Rollover demo: first fully-paid attending student also paid next term in full.
  const rolloverStudent = enrolledStudents.find((e) => e.grade.attends_remedial);
  if (rolloverStudent) {
    await RemedialPayment.create({
      academic_year_id: year2027.id,
      term_id: term2027T1.id,
      student_id: rolloverStudent.studentId,
      amount_paid_kes: 5000,
      payment_method: 'CASH',
      reference_code: `DEMO-ROLL-${rolloverStudent.studentId}`,
      paid_at: new Date(),
      recorded_by: clerk.id,
    });
  }
  console.log('payments seeded:', paymentRows.length, '+ rollover demo');

  // ---- timetable: week-scoped prep sessions (event week 11 has none) ----
  const termWeeks = computeTermWeeks(term2026T3.start_date, term2026T3.end_date);
  const periodRows = [];
  const sessionRows = [];
  const attendingGrades = grades.filter(({ grade }) => grade.attends_remedial);
  for (const week of termWeeks) {
    if (week.weekNumber === EVENT_WEEK_2026_T3) continue; // event week: no lessons
    for (const { grade } of attendingGrades) {
      for (const dayOfWeek of WEEKDAYS) {
        for (const prepName of ['Morning Preps', 'Evening Preps']) {
          const cfg = prepConfigFor(grade.section_id, prepName);
          periodRows.push({ name: prepName, start_time: cfg[2], end_time: cfg[3], order_index: 1, _week: week.weekNumber, _gradeId: grade.id, _day: dayOfWeek, _prep: prepName, _sectionId: grade.section_id });
        }
      }
    }
  }
  const createdPeriods = await Period.bulkCreate(periodRows.map(({ _week, _gradeId, _day, _prep, _sectionId, ...rest }) => rest));
  const periodByKey = new Map();
  createdPeriods.forEach((period, idx) => {
    const meta = periodRows[idx];
    periodByKey.set(`${meta._week}|${meta._gradeId}|${meta._day}|${meta._prep}`, period);
  });
  const slotRows = [];
  const slotMeta = [];
  for (const week of termWeeks) {
    if (week.weekNumber === EVENT_WEEK_2026_T3) continue;
    for (const { grade, streams } of attendingGrades) {
      const subjects = subjectsBySection.get(grade.section_id) || [];
      for (const dayOfWeek of WEEKDAYS) {
        for (const prepName of ['Morning Preps', 'Evening Preps']) {
          const period = periodByKey.get(`${week.weekNumber}|${grade.id}|${dayOfWeek}|${prepName}`);
          sessionRows.push({
            academic_year_id: year2026.id,
            term_id: term2026T3.id,
            section_id: grade.section_id,
            grade_level_id: grade.id,
            stream_id: null,
            period_id: period.id,
            name: prepName,
            start_time: period.start_time,
            end_time: period.end_time,
            day_of_week: dayOfWeek,
            week_number: week.weekNumber,
            schedule_type: 'CLASS',
          });
          void streams;
        }
      }
    }
  }
  const createdSessions = await TimetableSession.bulkCreate(sessionRows);
  const sessionByKey = new Map();
  createdSessions.forEach((session, idx) => {
    const meta = sessionRows[idx];
    sessionByKey.set(`${meta.week_number}|${meta.grade_level_id}|${meta.day_of_week}|${meta.name}`, session);
  });
  for (const week of termWeeks) {
    if (week.weekNumber === EVENT_WEEK_2026_T3) continue;
    for (const { grade, streams } of attendingGrades) {
      const subjects = subjectsBySection.get(grade.section_id) || [];
      for (const dayOfWeek of WEEKDAYS) {
        for (const prepName of ['Morning Preps', 'Evening Preps']) {
          const session = sessionByKey.get(`${week.weekNumber}|${grade.id}|${dayOfWeek}|${prepName}`);
          if (!session) continue;
          for (const stream of streams) {
            const streamTeacher = teachers.find((t) => t.stream.id === stream.id)?.user;
            const subject = subjects[(grade.grade_number + WEEKDAYS.indexOf(dayOfWeek) + (prepName === 'Evening Preps' ? 1 : 0) + (stream.name === 'South' ? 2 : 0)) % subjects.length];
            if (!subject || !streamTeacher) continue;
            slotRows.push({
              academic_year_id: year2026.id,
              term_id: term2026T3.id,
              session_id: session.id,
              lesson_template_id: null,
              lesson_name: subject.name,
              section_id: grade.section_id,
              grade_level_id: grade.id,
              stream_id: stream.id,
              subject_id: subject.id,
              period_id: session.period_id,
              teacher_id: streamTeacher.id,
              day_of_week: dayOfWeek,
            });
            slotMeta.push({ sessionId: session.id, weekNumber: week.weekNumber, prepName, streamId: stream.id, gradeId: grade.id });
          }
        }
      }
    }
  }
  const createdSlots = await TimetableSlot.bulkCreate(slotRows);
  console.log('sessions:', createdSessions.length, 'slots:', createdSlots.length, 'event week skipped:', EVENT_WEEK_2026_T3);

  // ---- attendance for weeks 14-16 (recent past + current week) ----
  const todayIso = new Date().toISOString().slice(0, 10);
  const attendanceWeeks = [14, 15, 16].map((n) => termWeeks[n - 1]).filter(Boolean);
  const studentsByStream = new Map();
  for (const entry of enrolledStudents) {
    const list = studentsByStream.get(Number(entry.stream.id)) || [];
    list.push(Number(entry.studentId));
    studentsByStream.set(Number(entry.stream.id), list);
  }
  const slotById = new Map(createdSlots.map((s, i) => [s.id, { slot: s, meta: slotMeta[i] }]));
  const attendanceRows = [];
  for (const { slot, meta } of slotById.values()) {
    const week = termWeeks[meta.weekNumber - 1];
    if (!week || !attendanceWeeks.includes(week)) continue;
    const dateIso = dateForWeekDay(week, slot.day_of_week);
    if (dateIso > todayIso) continue;
    for (const studentId of studentsByStream.get(Number(slot.stream_id)) || []) {
      const roll = (studentId * 7 + slot.id) % 20;
      attendanceRows.push({
        academic_year_id: year2026.id,
        term_id: term2026T3.id,
        timetable_slot_id: slot.id,
        student_id: studentId,
        attendance_date: dateIso,
        status: roll === 0 ? 'ABSENT' : roll === 1 ? 'EXCUSED' : 'PRESENT',
        marked_by: slot.teacher_id,
      });
    }
  }
  for (let i = 0; i < attendanceRows.length; i += 500) {
    // eslint-disable-next-line no-await-in-loop
    await LessonAttendance.bulkCreate(attendanceRows.slice(i, i + 500), { ignoreDuplicates: true });
  }
  console.log('attendance rows:', attendanceRows.length);

  // ---- lesson status records (current week Monday slots) ----
  const currentWeek = termWeeks.find((w) => todayIso >= w.startDate && todayIso <= w.endDate) || termWeeks[termWeeks.length - 1];
  const previousWeek = termWeeks[currentWeek.weekNumber - 2];
  const mondaySlots = createdSlots.filter((s) => s.day_of_week === 'MON' && slotMeta[createdSlots.indexOf(s)]?.weekNumber === currentWeek.weekNumber);
  const prevMondaySlots = createdSlots.filter((s) => s.day_of_week === 'MON' && slotMeta[createdSlots.indexOf(s)]?.weekNumber === previousWeek?.weekNumber);
  if (mondaySlots.length && previousWeek) {
    const prevSlot = prevMondaySlots.find((s) => s.stream_id === mondaySlots[0].stream_id && s.subject_id === mondaySlots[0].subject_id) || prevMondaySlots[0];
    const missed = await LessonStatusRecord.create({
      timetable_slot_id: prevSlot.id,
      scheduled_date: dateForWeekDay(previousWeek, 'MON'),
      status: 'MISSED',
      makeup_for_id: null,
      recorded_by: prevSlot.teacher_id,
    });
    await LessonStatusRecord.create({
      timetable_slot_id: mondaySlots[0].id,
      scheduled_date: dateForWeekDay(currentWeek, 'MON'),
      status: 'ATTENDED',
      makeup_for_id: null,
      recorded_by: mondaySlots[0].teacher_id,
    });
    if (prevSlot.stream_id === mondaySlots[0].stream_id && prevSlot.subject_id === mondaySlots[0].subject_id) {
      await LessonStatusRecord.create({
        timetable_slot_id: mondaySlots[0].id,
        scheduled_date: dateForWeekDay(currentWeek, 'MON'),
        status: 'MAKEUP',
        makeup_for_id: missed.id,
        recorded_by: mondaySlots[0].teacher_id,
      }).catch((e) => console.log('makeup seed skipped (unique):', e.message));
    }
  }

  // ---- claims + notifications ----
  await RemedialClaim.sync();
  await RemedialClaim.create({
    academic_year_id: year2026.id, term_id: term2026T3.id, submitted_by: teachers[8].user.id,
    amount_kes: 500, description: 'Seeded demo claim — chalk and markers', status: 'PENDING',
  });
  if (chairs[2]) {
    await RemedialClaim.create({
      academic_year_id: year2026.id, term_id: term2026T3.id, submitted_by: chairs[2].user.id,
      amount_kes: 1200, description: 'Seeded demo claim — revision printing', status: 'APPROVED',
    });
  }
  await TeacherNotification.create({
    user_id: teachers[8].user.id,
    notification_type: 'LESSON_ASSIGNED',
    message: `Seeded demo: you have been assigned to ${teachers[8].stream.code} lessons this term.`,
    metadata: { seeded: true },
  });
  await TeacherNotification.create({
    user_id: teachers[8].user.id,
    notification_type: 'LESSON_REMINDER',
    message: 'Seeded demo reminder: your next lesson starts soon.',
    metadata: { seeded: true, scheduledDate: todayIso },
  });

  const counts = {};
  for (const [label, model] of [
    ['sections', Section], ['grades', GradeLevel], ['streams', Stream], ['subjects', Subject],
    ['users', User], ['students', require('./src/database/models').Student],
    ['sessions', TimetableSession], ['slots', TimetableSlot], ['attendance', LessonAttendance],
    ['statusRecords', LessonStatusRecord], ['payments', RemedialPayment], ['claims', RemedialClaim],
    ['notifications', TeacherNotification], ['feeStructures', RemedialFeeStructure],
  ]) {
    // eslint-disable-next-line no-await-in-loop
    counts[label] = await model.count();
  }
  console.log('FINAL COUNTS', JSON.stringify(counts));
  await sequelize.close();
})().catch(async (error) => {
  console.error('SEED FAILED', error.stack);
  await sequelize.close();
  process.exit(1);
});
