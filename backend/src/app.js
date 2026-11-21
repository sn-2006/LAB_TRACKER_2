'use strict';
// Express application factory and composition root: builds repositories and services with
// constructor injection and registers routes in exactly the same order as the former server.js.
const express = require('express');
const cors = require('cors');

const { TeacherRepository } = require('./repositories/teacher.repository');
const { StudentRepository } = require('./repositories/student.repository');
const { LabSessionRepository } = require('./repositories/lab-session.repository');
const { StudentSessionRepository } = require('./repositories/student-session.repository');
const { ParticipationRepository } = require('./repositories/participation.repository');
const { AttendanceRepository } = require('./repositories/attendance.repository');
const { HealthRepository } = require('./repositories/health.repository');
const { LabDefinitionRepository } = require('./repositories/lab-definition.repository');
const { TimeAdjustmentRepository } = require('./repositories/time-adjustment.repository');
const { SessionLogFiles } = require('./utils/session-log-files');

const { TokenService } = require('./services/token.service');
const { BcryptPasswordHasher } = require('./security/password-hasher');
const { LoginRateLimiter } = require('./security/login-rate-limiter');
const { AuthService } = require('./services/auth.service');
const { LabSessionService } = require('./services/lab-session.service');
const { ParticipationService } = require('./services/participation.service');
const { MonitoringQueryService } = require('./services/monitoring-query.service');
const { AttendanceService } = require('./services/attendance.service');
const { LegacyStudentService } = require('./services/legacy-student.service');

const { createRequireAuth, createRequireStudentAuth } = require('./middleware/require-auth');
const { createRequestContext } = require('./middleware/request-context');
const { securityHeaders } = require('./middleware/security-headers');
const { createErrorHandler } = require('./middleware/error-handler');
const { createLogger } = require('./utils/logger');
const { registerAuthRoutes } = require('./routes/auth.routes');
const { registerAgentRoutes } = require('./routes/agent.routes');
const { registerHealthRoutes } = require('./routes/health.routes');
const { registerMonitoringRoutes } = require('./routes/monitoring.routes');
const { registerLabRoutes } = require('./routes/lab.routes');
const { registerAttendanceRoutes } = require('./routes/attendance.routes');
const { registerLegacyStudentRoutes } = require('./routes/legacy-student.routes');

// Maximum JSON request body (SEC-10). Same value as the Express default, now explicit.
const JSON_BODY_LIMIT = '100kb';

// `now` (optional) is the clock for time-based security state (rate limiter); tests inject a fake one.
function createApp({ pool, config, logger = createLogger(), now = Date.now }) {
  // --- data access ---
  const teacherRepo = new TeacherRepository({ pool });
  const studentRepo = new StudentRepository({ pool });
  const labSessionRepo = new LabSessionRepository({ pool });
  const studentSessionRepo = new StudentSessionRepository({ pool });
  const participationRepo = new ParticipationRepository({ pool });
  const attendanceRepo = new AttendanceRepository({ pool });
  const healthRepo = new HealthRepository({ pool });
  const labDefinitionRepo = new LabDefinitionRepository({ pool });
  const timeAdjustmentRepo = new TimeAdjustmentRepository({ pool });
  const logFiles = new SessionLogFiles({ sessionsDir: config.sessionsDir });

  // --- services ---
  const tokenService = new TokenService({ secret: config.jwtSecret, teacherTtlSeconds: config.teacherTokenTtlSeconds });
  const passwordHasher = new BcryptPasswordHasher({ cost: config.bcryptCost });
  const authService = new AuthService({ teacherRepo, studentRepo, tokenService, passwordHasher });
  const labSessionService = new LabSessionService({ labSessionRepo, studentSessionRepo });
  const participationService = new ParticipationService({
    authService,
    labSessionRepo,
    participationRepo,
    tokenService,
    config,
    clock: () => new Date(now()),
  });
  const monitoringQueryService = new MonitoringQueryService({
    studentSessionRepo,
    participationRepo,
    logFiles,
    config,
  });
  const attendanceService = new AttendanceService({ attendanceRepo });
  const legacyStudentService = new LegacyStudentService({ studentRepo, labSessionRepo, studentSessionRepo, logFiles });

  // --- HTTP ---
  // P4-2: correlation ID + access log, security headers, CORS allow-list (SEC-07), explicit body limit.
  const app = express();
  app.disable('x-powered-by');
  app.use(createRequestContext({ logger, accessLog: config.accessLog }));
  app.use(securityHeaders);
  // Origins not in the list get no Access-Control-Allow-Origin header. Requests without an Origin
  // header (student agents, curl, server-to-server) are not affected.
  app.use(cors({ origin: [...config.corsOrigins] }));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  const requireAuth = createRequireAuth(tokenService);
  const requireStudentAuth = createRequireStudentAuth(tokenService, participationRepo);

  // P4-8 (SEC-08, D6): one limiter per process for logins.
  const loginRateLimiter = new LoginRateLimiter({ ...config.loginRateLimit, now });
  registerAuthRoutes(app, { authService, requireAuth, loginRateLimiter, logger });
  registerAgentRoutes(app, {
    participationService,
    requireStudentAuth,
    loginRateLimiter,
    logger,
    now: () => new Date(now()),
  });
  registerHealthRoutes(app, { healthRepo });
  registerMonitoringRoutes(app, { monitoringQueryService, requireAuth });
  registerLabRoutes(app, { labSessionService, labDefinitionRepo, timeAdjustmentRepo, requireAuth, logger });
  registerAttendanceRoutes(app, { attendanceService, requireAuth });
  // P4-4 (C4, FR-LG-01, D8): legacy student endpoints exist only when explicitly enabled.
  if (config.legacyStudentApi === true) {
    logger.warn('legacy.enabled', {
      message: 'Deprecated, unauthenticated legacy student endpoints are ENABLED (loopback only). For controlled local testing only.',
    });
    registerLegacyStudentRoutes(app, { legacyStudentService, logger });
  }

  // Unknown routes keep Express's default 404 response (unchanged contract). Every error passed to
  // next(err), including body-parser errors, is rendered by the central handler (SEC-09).
  app.use(createErrorHandler({ logger }));

  return app;
}

module.exports = { createApp };
