const { Op } = require('sequelize');
const {
  LessonStatusRecord,
  LessonAttendance,
  StudentEnrollment,
} = require('../../database/models');

/**
 * Remove lesson status records (including makeup self-references) and attendance
 * rows tied to the given timetable slot IDs.
 */
async function removeTimetableHistory(slotIds, transaction) {
  if (!slotIds.length) return;

  const statusRecords = await LessonStatusRecord.findAll({
    where: { timetable_slot_id: { [Op.in]: slotIds } },
    attributes: ['id'],
    raw: true,
    transaction,
  });
  const statusIds = statusRecords.map((record) => record.id);

  if (statusIds.length) {
    await LessonStatusRecord.update(
      { makeup_for_id: null },
      { where: { makeup_for_id: { [Op.in]: statusIds } }, transaction }
    );
    await LessonStatusRecord.destroy({
      where: { id: { [Op.in]: statusIds } },
      transaction,
    });
  }

  await LessonAttendance.destroy({
    where: { timetable_slot_id: { [Op.in]: slotIds } },
    transaction,
  });
}

/**
 * Clear promotion self-references and delete student enrollments matching `where`.
 */
async function removeEnrollments(where, transaction) {
  const enrollments = await StudentEnrollment.findAll({
    where,
    attributes: ['id'],
    raw: true,
    transaction,
  });
  const enrollmentIds = enrollments.map((row) => row.id);
  if (!enrollmentIds.length) return;

  await StudentEnrollment.update(
    { promoted_from_enrollment_id: null },
    { where: { promoted_from_enrollment_id: { [Op.in]: enrollmentIds } }, transaction }
  );
  await StudentEnrollment.destroy({
    where: { id: { [Op.in]: enrollmentIds } },
    transaction,
  });
}

module.exports = {
  removeTimetableHistory,
  removeEnrollments,
};
