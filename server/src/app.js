require('dotenv').config();
const express = require('express');
const compression = require('compression');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');

const authRoutes = require('./domains/auth/authRoutes');
const academicCalendarRoutes = require('./domains/academic-calendar/academicCalendar.routes');
const sectionsRoutes = require('./domains/sections/sections.routes');
const learnersRoutes = require('./domains/learners/learnersRoutes');
const remedialRoutes = require('./domains/remedial/remedialRoutes');
const lessonsRoutes = require('./domains/remedial/lessons.routes');
const academicsRoutes = require('./domains/academics/academicsRoutes');
const adminRoutes = require('./domains/admin/adminRoutes');
const analyticsRoutes = require('./domains/analytics/analytics.routes');
const { createRateLimiter } = require('./shared/middleware/rateLimit');
const { notFoundHandler, errorHandler } = require('./shared/middleware/errorHandler');

const app = express();
app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') {
  // Behind the production reverse proxy: correct client IPs and secure
  // cookie handling. No effect in local development.
  app.set('trust proxy', 1);
}

app.use(helmet());
app.use(compression({ threshold: 1024 }));
app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
    exposedHeaders: ['x-academic-year-id', 'x-term-id', 'x-section-id'],
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(morgan('dev'));

app.get('/api/health', (_req, res) => {
  res.json({ success: true, status: 'ok', service: 'remedial-management-server' });
});

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
});

app.use('/api/auth/login', authRateLimiter);
app.use('/api/auth/change-password', authRateLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/academic-calendar', academicCalendarRoutes);
app.use('/api/sections', sectionsRoutes);
app.use('/api/learners', learnersRoutes);
app.use('/api/remedial', remedialRoutes);
app.use('/api/lessons', lessonsRoutes);
app.use('/api/academics', academicsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/analytics', analyticsRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
