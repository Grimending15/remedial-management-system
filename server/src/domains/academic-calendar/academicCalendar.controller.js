const { Op } = require('sequelize');
const { sequelize } = require('../../config/db');
const {
  AcademicYear,
  Term,
  Section,
  GradeLevel,
  Stream,
  TimetableSlot,
  TimetableSession,
  LessonTemplate,
  TeacherSubjectAssignment,
  ClassTeacherAssignment,
  PanelHeadAssignment,
  AcademicChairAssignment,
  RemedialFeeStructure,
  RemedialPayment,
  LessonAttendance,
  User,
} = require('../../database/models');
const bcrypt = require('bcryptjs');
const { AppError } = require('../../shared/middleware/errorHandler');
const { removeTimetableHistory, removeEnrollments } = require('../remedial/timetableCleanup');
const {
  getCalendarState,
  setManualCurrentAcademicYear,
  setManualCurrentPeriod,
  useDateBasedActivation,
} = require('./calendarService');

async function getCalendarContext(req, res, next) {
  try {
    const isPanelHead = req.user?.activeRole === 'panel_head';
    const gradeLevelIds = req.authScope?.gradeLevelIds || [];
    const streamIds = req.authScope?.streamIds || [];
    const sectionIds = req.authScope && !req.authScope.isUnrestricted
      ? (req.authScope.sectionAccessIds || req.authScope.sectionIds || []).filter((id) => Number(id) > 0)
      : null;
    const [calendarState, sections] = await Promise.all([
      req.calendarState
        ? Promise.resolve(req.calendarState)
        : getCalendarState({ synchronize: Boolean(req.user) }),
      Section.findAll({
        ...(sectionIds ? { where: { id: sectionIds.length ? sectionIds : [-1] } } : {}),
        order: [['id', 'ASC']],
        include: [
          {
            model: GradeLevel,
            as: 'gradeLevels',
            ...(isPanelHead
              ? { where: { id: gradeLevelIds.length ? gradeLevelIds : [-1] }, required: false }
              : {}),
            include: [{
              model: Stream,
              as: 'streams',
              ...(isPanelHead
                ? { where: { id: streamIds.length ? streamIds : [-1] }, required: false }
                : {}),
            }],
          },
        ],
      }),
    ]);

    return res.json({
      success: true,
      data: {
        academicYears: calendarState.academicYears,
        sections,
        currentYear: calendarState.currentYear,
        currentTerm: calendarState.currentTerm,
        nextAcademicYearId: calendarState.nextYearId,
        nextTermId: calendarState.nextTermId,
        defaultAcademicYearId: calendarState.defaultYearId,
        defaultTermId: calendarState.defaultTermId,
        calendarDate: calendarState.today,
        manualOverride: calendarState.manualOverride,
        activeContext: req.temporalContext || null,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listAcademicYears(_req, res, next) {
  try {
    const years = await AcademicYear.findAll({
      order: [['year_number', 'DESC']],
      include: [{ model: Term, as: 'terms' }],
    });
    return res.json({ success: true, data: years });
  } catch (err) {
    return next(err);
  }
}

async function createAcademicYear(req, res, next) {
  try {
    const { yearNumber, name, startDate, endDate, status = 'OPEN' } = req.body;
    if (!yearNumber || !name || !startDate || !endDate) {
      return next(new AppError('yearNumber, name, startDate, and endDate are required', 400, 'MISSING_FIELDS'));
    }
    const created = await AcademicYear.create({
      year_number: Number(yearNumber),
      name: String(name).trim(),
      start_date: startDate,
      end_date: endDate,
      is_current: false,
      status,
    });
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    return next(err);
  }
}

async function updateAcademicYear(req, res, next) {
  try {
    const year = await AcademicYear.findByPk(req.params.yearId);
    if (!year) return next(new AppError('Academic year not found', 404, 'YEAR_NOT_FOUND'));

    const calendarState = await getCalendarState({ synchronize: false });
    if (String(year.end_date).slice(0, 10) < calendarState.today) {
      return next(new AppError('Past academic years are read-only and cannot be edited.', 403, 'HISTORICAL_READ_ONLY'));
    }

    const { name, startDate, endDate, status } = req.body;
    await year.update({
      ...(name ? { name: String(name).trim() } : {}),
      ...(startDate ? { start_date: startDate } : {}),
      ...(endDate ? { end_date: endDate } : {}),
      ...(status ? { status } : {}),
    });
    return res.json({ success: true, data: year });
  } catch (err) {
    return next(err);
  }
}

async function deleteAcademicYear(req, res, next) {
  try {
    const year = await AcademicYear.findByPk(req.params.yearId);
    if (!year) return next(new AppError('Academic year not found', 404, 'YEAR_NOT_FOUND'));

    if (!['admin', 'superadmin'].includes(req.user?.activeRole)) {
      return next(new AppError('Only admin or superadmin can delete academic years', 403, 'INSUFFICIENT_ROLE'));
    }

    const deleteCalendarState = await getCalendarState({ synchronize: false });
    if (year.is_current || Number(deleteCalendarState.currentYear?.id) === Number(year.id)) {
      return next(new AppError('This is the current academic year. Set another year as current before deleting it.', 409, 'CURRENT_YEAR_DELETE_BLOCKED'));
    }

    const password = req.body?.password || req.body?.passcode;
    if (!password || String(password).trim() === '') {
      return next(new AppError('Your password is required to delete an academic year', 400, 'PASSCODE_REQUIRED'));
    }

    const user = await User.findByPk(req.user.id);
    if (!user || !user.password_hash) {
      return next(new AppError('User not found', 404, 'USER_NOT_FOUND'));
    }
    const validPassword = await bcrypt.compare(String(password), user.password_hash);
    if (!validPassword) {
      return next(new AppError('Incorrect password', 400, 'INVALID_PASSCODE'));
    }

    return sequelize.transaction(async (transaction) => {
      const [slots, sessions] = await Promise.all([
        TimetableSlot.findAll({ where: { academic_year_id: year.id }, attributes: ['id'], raw: true, transaction }),
        TimetableSession.findAll({ where: { academic_year_id: year.id }, attributes: ['id'], raw: true, transaction }),
      ]);
      const slotIds = slots.map((s) => s.id);
      const sessionIds = sessions.map((s) => s.id);
      await removeTimetableHistory(slotIds, transaction);
      await LessonAttendance.destroy({ where: { academic_year_id: year.id }, transaction });
      await removeEnrollments({ academic_year_id: year.id }, transaction);
      if (sessionIds.length) {
        await LessonTemplate.destroy({ where: { session_id: { [Op.in]: sessionIds } }, transaction });
      }
      await Promise.all([
        RemedialPayment.destroy({ where: { academic_year_id: year.id }, transaction }),
        RemedialFeeStructure.destroy({ where: { academic_year_id: year.id }, transaction }),
        ClassTeacherAssignment.destroy({ where: { academic_year_id: year.id }, transaction }),
        TeacherSubjectAssignment.destroy({ where: { academic_year_id: year.id }, transaction }),
        PanelHeadAssignment.destroy({ where: { academic_year_id: year.id }, transaction }),
        AcademicChairAssignment.destroy({ where: { academic_year_id: year.id }, transaction }),
        TimetableSlot.destroy({ where: { academic_year_id: year.id }, transaction }),
      ]);
      await TimetableSession.destroy({ where: { academic_year_id: year.id }, transaction });
      await Term.destroy({ where: { academic_year_id: year.id }, transaction });
      await year.destroy({ transaction });

      return res.json({ success: true, message: 'Academic year and all its records deleted' });
    });
  } catch (err) {
    return next(err);
  }
}

async function createTerm(req, res, next) {
  try {
    const { academicYearId, termNumber, name, startDate, endDate, status = 'OPEN' } = req.body;
    if (!academicYearId || !termNumber || !name || !startDate || !endDate) {
      return next(
        new AppError('academicYearId, termNumber, name, startDate, and endDate are required', 400, 'MISSING_FIELDS')
      );
    }
    const parentYear = await AcademicYear.findByPk(Number(academicYearId));
    if (!parentYear) {
      return next(new AppError('Academic year not found', 404, 'YEAR_NOT_FOUND'));
    }
    const createCalendarState = await getCalendarState({ synchronize: false });
    if (String(parentYear.end_date).slice(0, 10) < createCalendarState.today) {
      return next(new AppError('Past academic years are read-only and cannot be edited.', 403, 'HISTORICAL_READ_ONLY'));
    }
    const created = await Term.create({
      academic_year_id: Number(academicYearId),
      term_number: Number(termNumber),
      name: String(name).trim(),
      start_date: startDate,
      end_date: endDate,
      is_current: false,
      status,
    });
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    return next(err);
  }
}

async function updateTerm(req, res, next) {
  try {
    const term = await Term.findByPk(req.params.termId);
    if (!term) return next(new AppError('Term not found', 404, 'TERM_NOT_FOUND'));

    const calendarState = await getCalendarState({ synchronize: false });
    if (String(term.end_date).slice(0, 10) < calendarState.today) {
      return next(new AppError('Past terms are read-only and cannot be edited.', 403, 'HISTORICAL_READ_ONLY'));
    }

    const { name, startDate, endDate, status } = req.body;
    await term.update({
      ...(name ? { name: String(name).trim() } : {}),
      ...(startDate ? { start_date: startDate } : {}),
      ...(endDate ? { end_date: endDate } : {}),
      ...(status ? { status } : {}),
    });
    return res.json({ success: true, data: term });
  } catch (err) {
    return next(err);
  }
}

async function deleteTerm(req, res, next) {
  try {
    const term = await Term.findByPk(req.params.termId);
    if (!term) return next(new AppError('Term not found', 404, 'TERM_NOT_FOUND'));

    if (!['admin', 'superadmin'].includes(req.user?.activeRole)) {
      return next(new AppError('Only admin or superadmin can delete terms', 403, 'INSUFFICIENT_ROLE'));
    }

    const deleteCalendarState = await getCalendarState({ synchronize: false });
    if (term.is_current || Number(deleteCalendarState.currentTerm?.id) === Number(term.id)) {
      return next(new AppError('This is the current term. Set another term as current before deleting it.', 409, 'CURRENT_TERM_DELETE_BLOCKED'));
    }

    const password = req.body?.password || req.body?.passcode;
    if (!password || String(password).trim() === '') {
      return next(new AppError('Your password is required to delete a term', 400, 'PASSCODE_REQUIRED'));
    }

    const user = await User.findByPk(req.user.id);
    if (!user || !user.password_hash) {
      return next(new AppError('User not found', 404, 'USER_NOT_FOUND'));
    }
    const validPassword = await bcrypt.compare(String(password), user.password_hash);
    if (!validPassword) {
      return next(new AppError('Incorrect password', 400, 'INVALID_PASSCODE'));
    }

    return sequelize.transaction(async (transaction) => {
      const [slots, sessions] = await Promise.all([
        TimetableSlot.findAll({ where: { term_id: term.id }, attributes: ['id'], raw: true, transaction }),
        TimetableSession.findAll({ where: { term_id: term.id }, attributes: ['id'], raw: true, transaction }),
      ]);
      const slotIds = slots.map((s) => s.id);
      const sessionIds = sessions.map((s) => s.id);
      await removeTimetableHistory(slotIds, transaction);
      await LessonAttendance.destroy({ where: { term_id: term.id }, transaction });
      await removeEnrollments({ term_id: term.id }, transaction);
      if (sessionIds.length) {
        await LessonTemplate.destroy({ where: { session_id: { [Op.in]: sessionIds } }, transaction });
      }
      await Promise.all([
        RemedialPayment.destroy({ where: { term_id: term.id }, transaction }),
        RemedialFeeStructure.destroy({ where: { term_id: term.id }, transaction }),
        TeacherSubjectAssignment.destroy({ where: { term_id: term.id }, transaction }),
        TimetableSlot.destroy({ where: { term_id: term.id }, transaction }),
      ]);
      await TimetableSession.destroy({ where: { term_id: term.id }, transaction });
      await term.destroy({ transaction });

      return res.json({ success: true, message: 'Term and all its records deleted' });
    });
  } catch (err) {
    return next(err);
  }
}

async function setCurrentAcademicYear(req, res, next) {
  try {
    const yearId = Number(req.params.yearId);
    if (!Number.isInteger(yearId) || yearId < 1) {
      return next(new AppError('Invalid academic year', 400, 'INVALID_ACADEMIC_YEAR'));
    }
    const data = await setManualCurrentAcademicYear(yearId);
    return res.json({
      success: true,
      message: 'Academic year and its selected term are now manually current.',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function setCurrentTerm(req, res, next) {
  try {
    const termId = Number(req.params.termId);
    if (!Number.isInteger(termId) || termId < 1) {
      return next(new AppError('Invalid term', 400, 'INVALID_TERM'));
    }
    const term = await Term.findByPk(termId, { attributes: ['id', 'academic_year_id'] });
    if (!term) return next(new AppError('Term not found', 404, 'TERM_NOT_FOUND'));
    const data = await setManualCurrentPeriod(term.academic_year_id, term.id);
    return res.json({
      success: true,
      message: 'Term and its academic year are now manually current.',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function useAutomaticActivation(_req, res, next) {
  try {
    const data = await useDateBasedActivation();
    return res.json({
      success: true,
      message: 'Academic period activation now follows the configured calendar dates.',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getCalendarContext,
  listAcademicYears,
  createAcademicYear,
  updateAcademicYear,
  deleteAcademicYear,
  createTerm,
  updateTerm,
  deleteTerm,
  setCurrentAcademicYear,
  setCurrentTerm,
  useAutomaticActivation,
};
