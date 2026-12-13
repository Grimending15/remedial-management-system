require('dotenv').config();
const { Op } = require('sequelize');
const { sequelize, Sequelize } = require('../../config/db');
const { TimetableSession, TimetableSlot, LessonTemplate } = require('../models');

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  try {
    await queryInterface.changeColumn('timetable_sessions', 'schedule_type', {
      type: Sequelize.ENUM('BLOCK', 'STREAM', 'CLASS'),
      allowNull: false,
      defaultValue: 'CLASS',
    });
    await queryInterface.changeColumn('timetable_slots', 'subject_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await queryInterface.changeColumn('timetable_slots', 'teacher_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });

    const indexes = await queryInterface.showIndex('timetable_sessions');
    const oldSessionIndexes = indexes.filter((index) => {
      if (!index.unique) return false;
      const fields = index.fields.map((field) => field.attribute).join(',');
      return index.name === 'uniq_stream_session_period' ||
        index.name === 'uniq_grade_session_period' ||
        index.name === 'uniq_class_session_period' ||
        fields === 'academic_year_id,term_id,grade_level_id,stream_id,day_of_week,start_time,end_time' ||
        fields === 'academic_year_id,term_id,grade_level_id,day_of_week,start_time,end_time';
    });
    for (const index of oldSessionIndexes) {
      await queryInterface.removeIndex('timetable_sessions', index.name);
    }

    await sequelize.transaction(async (transaction) => {
      const streamSessions = await TimetableSession.findAll({
        where: {
          schedule_type: 'STREAM',
          stream_id: { [Op.ne]: null },
        },
        order: [['id', 'ASC']],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const groups = new Map();
      for (const session of streamSessions) {
        const key = [
          session.academic_year_id,
          session.term_id,
          session.section_id,
          session.grade_level_id,
          session.day_of_week,
          String(session.start_time).slice(0, 8),
          String(session.end_time).slice(0, 8),
        ].join(':');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(session);
      }

      for (const sessions of groups.values()) {
        const [canonical, ...duplicates] = sessions;
        for (const duplicate of duplicates) {
          const plans = await LessonTemplate.findAll({
            where: { session_id: duplicate.id },
            transaction,
          });
          for (const plan of plans) {
            const matchingPlan = await LessonTemplate.findOne({
              where: { session_id: canonical.id, name: plan.name },
              transaction,
            });
            if (matchingPlan) {
              await TimetableSlot.update(
                { lesson_template_id: matchingPlan.id },
                { where: { lesson_template_id: plan.id }, transaction }
              );
              await plan.destroy({ transaction });
            } else {
              await plan.update({ session_id: canonical.id }, { transaction });
            }
          }
          await TimetableSlot.update(
            { session_id: canonical.id },
            { where: { session_id: duplicate.id }, transaction }
          );
          await duplicate.destroy({ transaction });
        }
        await canonical.update({
          stream_id: null,
          schedule_type: 'CLASS',
        }, { transaction });
      }
    });

    const updatedIndexes = await queryInterface.showIndex('timetable_sessions');
    if (!updatedIndexes.some((index) => index.name === 'idx_class_session_period')) {
      await queryInterface.addIndex(
        'timetable_sessions',
        ['academic_year_id', 'term_id', 'grade_level_id', 'day_of_week', 'start_time', 'end_time', 'schedule_type'],
        { name: 'idx_class_session_period' }
      );
    }
    if (!updatedIndexes.some((index) => index.name === 'idx_class_timetable_scope')) {
      await queryInterface.addIndex(
        'timetable_sessions',
        ['schedule_type', 'academic_year_id', 'term_id', 'section_id', 'grade_level_id'],
        { name: 'idx_class_timetable_scope' }
      );
    }
    console.log('Class lessons and optional stream subject/teacher assignments are ready.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to migrate class-scoped timetable sessions:', error);
  process.exitCode = 1;
});
