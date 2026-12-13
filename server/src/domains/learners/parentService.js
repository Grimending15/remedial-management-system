const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const {
  sequelize,
  User,
  Role,
  UserRole,
  Student,
  StudentEnrollment,
  ParentStudent,
} = require('../../database/models');
const { AppError } = require('../../shared/middleware/errorHandler');
const { normalizePhone } = require('../../shared/utils/phone');

const relationships = new Set(['MOTHER', 'FATHER', 'GUARDIAN']);
const parentSlots = ['ONE', 'TWO'];

function normalizeParentDetails(input) {
  const fullName = input?.fullName ? String(input.fullName).trim() : '';
  const rawEmail = input?.email ? String(input.email).trim().toLowerCase() : '';
  const email = rawEmail || null;
  const phone = normalizePhone(input?.phone);

  if (!fullName || !phone) {
    throw new AppError('Parent full name and a valid phone number are required', 400, 'INVALID_PARENT');
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Enter a valid parent email address', 400, 'INVALID_PARENT_EMAIL');
  }

  return { fullName, email, phone };
}

async function getScopedStudentIds(authScope, transaction = null) {
  if (!authScope || (authScope.isUnrestricted && !authScope.selectedSectionId)) return null;

  const where = {
    enrollment_status: { [Op.in]: ['ACTIVE', 'RE_ENROLLED_AFTER_EXIT'] },
  };
  if (authScope.academicYearId) {
    where.academic_year_id = Number(authScope.academicYearId);
  }
  if (authScope.streamIds?.length) {
    where.stream_id = { [Op.in]: authScope.streamIds };
  }
  if (authScope.gradeLevelIds?.length) {
    where.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
  }
  const sectionIds = authScope.selectedSectionId
    ? [authScope.selectedSectionId]
    : authScope.sectionIds;
  if (sectionIds?.length) {
    where.section_id = { [Op.in]: sectionIds };
  }
  if (!authScope.streamIds?.length && !authScope.gradeLevelIds?.length && !sectionIds?.length) {
    return [];
  }

  const enrollments = await StudentEnrollment.findAll({
    where,
    attributes: ['student_id'],
    group: ['student_id'],
    transaction,
  });
  return enrollments.map((enrollment) => enrollment.student_id);
}

function normalizeStudentLinks(studentLinks) {
  if (!Array.isArray(studentLinks) || studentLinks.length === 0) {
    throw new AppError('Select at least one student for this parent', 400, 'PARENT_STUDENT_REQUIRED');
  }
  if (studentLinks.length > 100) {
    throw new AppError('A parent can be linked to at most 100 students per request', 400, 'TOO_MANY_STUDENTS');
  }

  const normalized = studentLinks.map((link) => {
    const studentId = Number(link?.studentId);
    const relationship = String(link?.relationship || 'GUARDIAN').toUpperCase();
    if (!Number.isInteger(studentId) || studentId < 1) {
      throw new AppError('Invalid student selection', 400, 'INVALID_STUDENT');
    }
    if (!relationships.has(relationship)) {
      throw new AppError('Select a valid parent relationship', 400, 'INVALID_RELATIONSHIP');
    }
    return { studentId, relationship };
  });

  if (new Set(normalized.map((link) => link.studentId)).size !== normalized.length) {
    throw new AppError('A student can only be selected once per parent', 400, 'DUPLICATE_STUDENT');
  }
  return normalized;
}

async function findOrCreateParent(details, transaction) {
  const emailMatch = details.email
    ? await User.findOne({
        where: { email: details.email },
        transaction,
        lock: transaction.LOCK.UPDATE,
      })
    : null;
  const phoneCandidates = [
    details.phone,
    `+${details.phone}`,
    details.phone.slice(3),
    `0${details.phone.slice(3)}`,
  ];
  const phoneMatch = await User.findOne({
    where: { phone: { [Op.in]: phoneCandidates } },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (emailMatch && phoneMatch && emailMatch.id !== phoneMatch.id) {
    throw new AppError(
      'The supplied email and phone belong to different accounts',
      409,
      'PARENT_IDENTITY_CONFLICT'
    );
  }

  const existing = emailMatch || phoneMatch;
  let user = existing;
  let created = false;
  const parentRole = await Role.findOne({ where: { slug: 'parent' }, transaction });
  if (!parentRole) {
    throw new AppError('Parent role is not configured', 500, 'ROLE_NOT_CONFIGURED');
  }

  if (existing) {
    if (existing.user_type !== 'PARENT') {
      throw new AppError('The supplied email or phone is already used by a staff account', 409, 'ACCOUNT_TYPE_CONFLICT');
    }
    if (!existing.is_active) {
      throw new AppError('The matching parent account is inactive', 409, 'PARENT_INACTIVE');
    }
    const assignedParentRole = await UserRole.findOne({
      where: { user_id: existing.id, role_id: parentRole.id },
      transaction,
    });
    if (!assignedParentRole) {
      await UserRole.create(
        { user_id: existing.id, role_id: parentRole.id },
        { transaction }
      );
    }
  } else {
    user = await User.create(
      {
        user_type: 'PARENT',
        full_name: details.fullName,
        email: details.email,
        phone: details.phone,
        password_hash: await bcrypt.hash(details.phone, 10),
        must_change_password: true,
        is_active: true,
      },
      { transaction }
    );
    await UserRole.create(
      { user_id: user.id, role_id: parentRole.id },
      { transaction }
    );
    created = true;
  }

  return { user, created };
}

async function createParentWithStudents(parentDetails, studentLinks, transaction = null, authScope = null) {
  const details = normalizeParentDetails(parentDetails);
  const links = normalizeStudentLinks(studentLinks);
  const work = async (tx) => {
    const studentIds = [...new Set(links.map((link) => link.studentId))].sort((a, b) => a - b);
    const students = await Student.findAll({
      where: { id: { [Op.in]: studentIds } },
      attributes: ['id'],
      order: [['id', 'ASC']],
      transaction: tx,
      lock: tx.LOCK.UPDATE,
    });
    if (students.length !== studentIds.length) {
      throw new AppError('One or more selected students could not be found', 404, 'STUDENT_NOT_FOUND');
    }
    const scopedStudentIds = await getScopedStudentIds(authScope, tx);
    if (scopedStudentIds && studentIds.some((studentId) => !scopedStudentIds.includes(studentId))) {
      throw new AppError('You can only link parents to students in your assigned scope', 403, 'STUDENT_OUT_OF_SCOPE');
    }

    const { user, created } = await findOrCreateParent(details, tx);
    const linkedStudentIds = [];

    for (const link of links) {
      const existingLink = await ParentStudent.findOne({
        where: { parent_id: user.id, student_id: link.studentId },
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (existingLink) {
        if (existingLink.relationship !== link.relationship) {
          await existingLink.update({ relationship: link.relationship }, { transaction: tx });
        }
        linkedStudentIds.push(link.studentId);
        continue;
      }

      const studentLinksForChild = await ParentStudent.findAll({
        where: { student_id: link.studentId },
        attributes: ['parent_slot'],
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      const usedSlots = new Set(studentLinksForChild.map((studentLink) => studentLink.parent_slot));
      const parentSlot = parentSlots.find((slot) => !usedSlots.has(slot));
      if (!parentSlot) {
        throw new AppError(
          'A student can have no more than two linked parents',
          409,
          'PARENT_LIMIT_REACHED'
        );
      }

      await ParentStudent.create(
        {
          parent_id: user.id,
          student_id: link.studentId,
          parent_slot: parentSlot,
          relationship: link.relationship,
        },
        { transaction: tx }
      );
      linkedStudentIds.push(link.studentId);
    }

    return {
      parent: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
      },
      created,
      linkedStudentIds,
    };
  };

  return transaction ? work(transaction) : sequelize.transaction(work);
}

async function createParentsForStudent(parentInputs, studentId, transaction) {
  if (!Array.isArray(parentInputs) || parentInputs.length < 1 || parentInputs.length > 2) {
    throw new AppError('Provide one or two parent records for the student', 400, 'INVALID_PARENT_COUNT');
  }

  const details = parentInputs.map(normalizeParentDetails);
  const phoneNumbers = details.map((parent) => parent.phone);
  const emails = details.map((parent) => parent.email).filter(Boolean);
  if (new Set(phoneNumbers).size !== phoneNumbers.length || new Set(emails).size !== emails.length) {
    throw new AppError('The same parent cannot be entered more than once', 400, 'DUPLICATE_PARENT');
  }

  const results = [];
  for (let index = 0; index < parentInputs.length; index += 1) {
    results.push(
      await createParentWithStudents(
        parentInputs[index],
        [{ studentId, relationship: parentInputs[index].relationship }],
        transaction
      )
    );
  }
  return results;
}

module.exports = {
  createParentWithStudents,
  createParentsForStudent,
  getScopedStudentIds,
};
