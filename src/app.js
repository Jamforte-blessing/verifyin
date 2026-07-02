const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const { initializeDatabase } = require('./shared/database');
const authMiddleware = require('./shared/middleware/auth');

const BASE = (process.env.APP_BASE_PATH || '').replace(/\/$/, '');
const app = express();

function normalizeOrigin(origin) {
  return origin?.replace(/\/$/, '');
}

const allowedOrigins = new Set([
  'https://att.jamfortetech.com',
  process.env.FRONTEND_URL,
].filter(Boolean).map(normalizeOrigin));

if (process.env.NODE_ENV !== 'production') {
  allowedOrigins.add('http://localhost:3000');
  allowedOrigins.add('http://localhost:5173');
}

function isOriginAllowed(origin) {
  if (!origin) return true;
  return allowedOrigins.has(normalizeOrigin(origin));
}

function applyCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', normalizeOrigin(origin));
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
}

const corsOptions = {
  origin(origin, callback) {
    if (isOriginAllowed(origin)) {
      callback(null, origin || true);
    } else {
      callback(null, false);
    }
  },
  credentials: true,
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

app.use(cors(corsOptions));
app.options(`${BASE || ''}/*`, cors(corsOptions));
app.use(express.json());
app.use(morgan('dev'));

const PORT = process.env.PORT || 5000;

const dbInitPromise = initializeDatabase()
  .then(() => console.log('Database initialized successfully'))
  .catch((err) => {
    console.error('Failed to initialize database:', err.message);
    throw err;
  });

app.use(async (req, res, next) => {
  try {
    await dbInitPromise;
    next();
  } catch (err) {
    applyCorsHeaders(req, res);
    res.status(503).json({ error: 'Database unavailable' });
  }
});

const swaggerUi = require('swagger-ui-express');
const swaggerDocument = require('../swagger.json');
const router = express.Router();

router.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

router.get('/api/test-email', async (_req, res) => {
  const sgMail = require('@sendgrid/mail');
  const { SENDGRID_API_KEY, SENDGRID_FROM } = process.env;
  if (!SENDGRID_API_KEY || !SENDGRID_FROM) {
    return res.status(500).json({ error: 'SENDGRID_API_KEY or SENDGRID_FROM not set' });
  }
  sgMail.setApiKey(SENDGRID_API_KEY);
  try {
    await sgMail.send({
      from: SENDGRID_FROM,
      to: SENDGRID_FROM,
      subject: 'SendGrid email test',
      text: 'If you see this, SendGrid email is working.',
    });
    res.json({ success: true, from: SENDGRID_FROM });
  } catch (err) {
    res.status(500).json({ error: err.message, code: err.code, response: err.response?.body });
  }
});

router.use('/api/auth', require('./modules/auth/auth.routes'));
router.use('/api/desk', require('./modules/kiosk/kiosk.routes'));
router.use('/api/companies', authMiddleware, authMiddleware.requireAdmin, require('./modules/companies/company.routes'));
router.use('/api/departments', authMiddleware, authMiddleware.requireAdmin, require('./modules/companies/department.routes'));
router.use('/api/units', authMiddleware, authMiddleware.requireAdmin, require('./modules/companies/unit.routes'));
router.use('/api/employees', authMiddleware, authMiddleware.requireAdmin, require('./modules/employees/employee.routes'));
router.use('/api/attendance', authMiddleware, authMiddleware.requireAdmin, require('./modules/attendance/attendance.routes'));
router.use('/api/settings', authMiddleware, authMiddleware.requireAdmin, require('./modules/settings/settings.routes'));
router.use('/api/reports', authMiddleware, authMiddleware.requireAdmin, require('./modules/reports/report.routes'));
router.use('/api/dashboard', authMiddleware, authMiddleware.requireAdmin, require('./modules/dashboard/dashboard.routes'));
router.use('/api/access', authMiddleware, authMiddleware.requireAdmin, authMiddleware.requireSuperAdmin, require('./modules/adminAccounts/adminAccounts.routes'));
router.use('/api/analytics', authMiddleware, authMiddleware.requireAdmin, require('./modules/analytics/analytics.routes'));
router.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

app.use(BASE, router);

app.use((err, req, res, next) => {
  applyCorsHeaders(req, res);
  console.error(err.stack);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
});

function startServer() {
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  });
}

if (typeof PhusionPassenger !== 'undefined') {
  dbInitPromise.catch((err) => console.error('Database init failed:', err.message));
} else if (require.main === module) {
  dbInitPromise.then(startServer).catch(() => process.exit(1));
}

module.exports = app;
