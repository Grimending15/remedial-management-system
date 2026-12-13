class AppError extends Error {
  constructor(message, statusCode = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }
}

function notFoundHandler(req, res, next) {
  next(
    new AppError(
      'We could not find the requested page or information. Check the address and try again.',
      404,
      'NOT_FOUND'
    )
  );
}

function getFieldLabel(field) {
  const labels = {
    academic_year_id: 'Academic year',
    admission_number: 'Admission number',
    amount_paid_kes: 'Payment amount',
    end_date: 'End date',
    email: 'Email address',
    full_name: 'Name',
    grade_level_id: 'Class',
    name: 'Name',
    phone: 'Phone number',
    section_id: 'Section',
    start_date: 'Start date',
    staff_number: 'Staff number',
    stream_id: 'Stream',
    subject_id: 'Subject',
    term_id: 'Term',
    term_number: 'Term number',
    teacher_id: 'Teacher',
    user_id: 'User',
    year_number: 'Academic year number',
  };
  const key = String(field || '').split('.').pop();
  return labels[key] || key.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) || 'Value';
}

function getValidationMessage(error) {
  const label = getFieldLabel(error.path);
  const validationType = `${error.type || ''} ${error.validatorKey || ''}`.toLowerCase();
  if (validationType.includes('unique') || validationType.includes('not_unique')) {
    return `${label} is already in use.`;
  }
  if (validationType.includes('notnull') || validationType.includes('not_null') || validationType.includes('is_null')) {
    return `${label} is required.`;
  }
  if (validationType.includes('email')) {
    return 'Enter a valid email address.';
  }
  if (validationType.includes('isin') || validationType.includes('is_in')) {
    return `Choose a valid ${label.toLowerCase()}.`;
  }
  if (validationType.includes('len') || validationType.includes('length')) {
    return `${label} has an invalid length. Check it and try again.`;
  }
  return `Check ${label.toLowerCase()} and try again.`;
}

function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ${err.statusCode} ${err.code}: ${err.message}`);
    }
    return res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  if (err.name === 'SequelizeValidationError' || err.name === 'SequelizeUniqueConstraintError') {
    const details = (err.errors || []).map((e) => ({
      field: getFieldLabel(e.path),
      message: getValidationMessage(e),
    }));
    return res.status(422).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: details[0]?.message || 'Please check the information you entered and try again.',
      details,
    });
  }

  if (err.name === 'SequelizeForeignKeyConstraintError') {
    return res.status(409).json({
      success: false,
      code: 'RECORD_IN_USE',
      message: 'This record is still linked to other records. Remove or reassign those records first, then try again.',
    });
  }

  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'The information you sent is too large. Please send fewer items at once.',
    });
  }

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_REQUEST',
      message: 'We could not read your request. Please refresh the page and try again.',
    });
  }

  if (
    err.name === 'SequelizeConnectionError' ||
    err.name === 'SequelizeConnectionRefusedError' ||
    err.name === 'SequelizeHostNotFoundError'
  ) {
    return res.status(503).json({
      success: false,
      code: 'SERVICE_UNAVAILABLE',
      message: 'The school database is temporarily unavailable. Please try again in a moment.',
    });
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      code: 'INVALID_TOKEN',
      message: 'Your session has expired. Please sign in again.',
    });
  }

  console.error('[UnhandledError]', err);
  return res.status(500).json({
    success: false,
    code: 'INTERNAL_SERVER_ERROR',
    message: 'We could not complete your request because of a system problem. Please try again. If it continues, contact support.',
  });
}

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler,
};
