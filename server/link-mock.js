const bcrypt = require('bcryptjs');
const {
  sequelize, Role, User, UserRole, UserSection, GradeLevel, Stream, Subject,
  AcademicChairAssignment, PanelHeadAssignment, TeacherSubjectAssignment,
} = require('./src/database/models');

const FIRST = ['Brian', 'Kevin', 'David', 'Samuel', 'Peter', 'John', 'James', 'Daniel', 'Michael', 'Stephen', 'Joseph', 'Francis', 'George', 'Paul', 'Antony', 'Dennis', 'Andrew', 'Moses', 'Emmanuel', 'Victor'];
const LAST = ['Odhiambo', 'Ochieng', 'Bett', 'Mwangi', 'Barasa', 'Kyalo', 'Njoroge', 'Langat', 'Achieng', 'Rotich', 'Kamau', 'Wekesa', 'Nyandika', 'Korir', 'Nzomo', 'Nabwire', 'Githinji', 'Khisa', 'Chelimo', 'Mogire'];

(async () => {
  const yearRow = (await sequelize.query('SELECT id FROM academic_years ORDER BY year_number DESC LIMIT 1'))[0][0];
  const termRow = (await sequelize.query(
    `SELECT id FROM terms WHERE academic_year_id=${yearRow.id} ORDER BY term_number DESC LIMIT 1`
  ))[0][0];
  const yearId = yearRow.id;
  const termId = termRow.id;
  const roleBySlug = new Map((await Role.findAll({ raw: true })).map((r) => [r.slug, r]));

  async function ensureUser({ email, fullName, staffNumber, phone, roleSlugs }) {
    let user = await User.findOne({ where: { email } });
    if (!user) {
      user = await User.create({
        user_type: 'STAFF', full_name: fullName, email, phone, staff_number: staffNumber,
        gender: 'MALE', password_hash: await bcrypt.hash(phone, 10), must_change_password: false, is_active: true,
      });
    }
    for (const slug of roleSlugs) {
      // eslint-disable-next-line no-await-in-loop
      await UserRole.findOrCreate({ where: { user_id: user.id, role_id: roleBySlug.get(slug).id } });
    }
    return user;
  }

  const grades = await GradeLevel.findAll({ order: [['grade_number', 'ASC']] });
  const gradeByNumber = new Map(grades.map((g) => [g.grade_number, g]));

  // Chairs for Grades 1-3 (existing chairs cover 4-9).
  for (let n = 7; n <= 9; n += 1) {
    const grade = gradeByNumber.get(n - 6);
    // eslint-disable-next-line no-await-in-loop
    const chair = await ensureUser({
      email: `demo.chair${n}@example.com`,
      fullName: `${FIRST[n % FIRST.length]} ${LAST[(n * 3) % LAST.length]} (Demo Chair)`,
      staffNumber: `CHR-26${String(n).padStart(3, '0')}`,
      phone: `0746${String(200000 + n * 149).slice(-6)}`,
      roleSlugs: ['academic_chair', 'teacher'],
    });
    // eslint-disable-next-line no-await-in-loop
    await UserSection.findOrCreate({ where: { user_id: chair.id, section_id: grade.section_id } });
    // eslint-disable-next-line no-await-in-loop
    await AcademicChairAssignment.findOrCreate({
      where: { grade_level_id: grade.id },
      defaults: { user_id: chair.id, section_id: grade.section_id, academic_year_id: yearId },
    }).catch(() => {});
  }
  console.log('chairs for grades 1-3 linked');

  // Teachers by section (from class teacher assignments' streams).
  const teachers = await User.findAll({
    where: { email: { [require('sequelize').Op.like]: 'demo.teach%' } },
    order: [['id', 'ASC']],
  });
  const classAssignments = await require('./src/database/models').ClassTeacherAssignment.findAll({ raw: true });
  const teacherByStream = new Map(classAssignments.map((a) => [Number(a.stream_id), Number(a.user_id)]));
  const streams = await Stream.findAll({ raw: true });
  const streamById = new Map(streams.map((s) => [Number(s.id), s]));
  const sectionTeachers = new Map();
  for (const assignment of classAssignments) {
    const stream = streamById.get(Number(assignment.stream_id));
    const grade = grades.find((g) => g.id === stream?.grade_level_id);
    if (!grade) continue;
    const list = sectionTeachers.get(grade.section_id) || [];
    if (!list.includes(Number(assignment.user_id))) list.push(Number(assignment.user_id));
    sectionTeachers.set(grade.section_id, list);
  }

  // Panel head for every subject in every section.
  const subjects = await Subject.findAll({ raw: true });
  let panelCount = 0;
  const perSectionIndex = new Map();
  for (const subject of subjects) {
    const candidates = sectionTeachers.get(subject.section_id) || [];
    if (!candidates.length) continue;
    const idx = perSectionIndex.get(subject.section_id) || 0;
    perSectionIndex.set(subject.section_id, idx + 1);
    const userId = candidates[idx % candidates.length];
    // eslint-disable-next-line no-await-in-loop
    await UserRole.findOrCreate({ where: { user_id: userId, role_id: roleBySlug.get('panel_head').id } });
    // eslint-disable-next-line no-await-in-loop
    const [row, created] = await PanelHeadAssignment.findOrCreate({
      where: { user_id: userId, section_id: subject.section_id, subject_id: subject.id },
      defaults: { academic_year_id: yearId },
    });
    if (created) panelCount += 1;
    void row;
  }
  console.log('panel head assignments added:', panelCount, 'total subjects:', subjects.length);

  // Full teacher-subject coverage: every stream teacher teaches every subject of their section for their stream.
  const tsaRows = [];
  for (const assignment of classAssignments) {
    const stream = streamById.get(Number(assignment.stream_id));
    const grade = grades.find((g) => g.id === stream?.grade_level_id);
    if (!grade) continue;
    for (const subject of subjects.filter((s) => Number(s.section_id) === Number(grade.section_id))) {
      tsaRows.push({
        teacher_id: assignment.user_id,
        subject_id: subject.id,
        section_id: grade.section_id,
        grade_level_id: grade.id,
        stream_id: stream.id,
        academic_year_id: yearId,
        term_id: termId,
      });
    }
  }
  const before = await TeacherSubjectAssignment.count();
  await TeacherSubjectAssignment.bulkCreate(tsaRows, { ignoreDuplicates: true });
  const after = await TeacherSubjectAssignment.count();
  console.log('teacher_subject_assignments:', before, '->', after);

  // Chairs also teach: assign each chair 2 subjects across their grade's streams.
  const chairAssignments = await AcademicChairAssignment.findAll({ raw: true });
  const chairRows = [];
  for (const assignment of chairAssignments) {
    const grade = grades.find((g) => g.id === assignment.grade_level_id);
    if (!grade) continue;
    const gradeStreams = streams.filter((s) => Number(s.grade_level_id) === Number(grade.id));
    const gradeSubjects = subjects.filter((s) => Number(s.section_id) === Number(grade.section_id)).slice(0, 2);
    for (const stream of gradeStreams) {
      for (const subject of gradeSubjects) {
        chairRows.push({
          teacher_id: assignment.user_id,
          subject_id: subject.id,
          section_id: grade.section_id,
          grade_level_id: grade.id,
          stream_id: stream.id,
          academic_year_id: yearId,
          term_id: termId,
        });
      }
    }
  }
  await TeacherSubjectAssignment.bulkCreate(chairRows, { ignoreDuplicates: true });
  console.log('chair subject assignments added, total now:', await TeacherSubjectAssignment.count());

  await sequelize.close();
  console.log('LINKING DONE');
})().catch(async (error) => {
  console.error('LINK FAILED', error.stack);
  await sequelize.close();
  process.exit(1);
});
