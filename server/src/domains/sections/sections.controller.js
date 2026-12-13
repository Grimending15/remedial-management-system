const { Op } = require('sequelize');
const { Section, GradeLevel, Stream } = require('../../database/models');

async function listSections(req, res, next) {
  try {
    const where = {};
    if (req.authScope && !req.authScope.isUnrestricted) {
      const allowedIds = (req.authScope.sectionAccessIds || req.authScope.sectionIds || []).filter(
        (id) => Number(id) > 0
      );
      where.id = { [Op.in]: allowedIds.length ? allowedIds : [-1] };
    }

    const sections = await Section.findAll({
      where,
      order: [['id', 'ASC']],
      include: [
        {
          model: GradeLevel,
          as: 'gradeLevels',
          order: [['grade_number', 'ASC']],
          include: [{ model: Stream, as: 'streams' }],
        },
      ],
    });
    return res.json({ success: true, data: sections });
  } catch (err) {
    return next(err);
  }
}

module.exports = { listSections };
