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
const { EventRepository } = require('./repositories/event.repository');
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
const { ExpiryService } = require('./services/expiry.service');
const { EventIngestionService } = require('./services/event-ingestion.service');
const { AppError } = require('./http/app-error');
const { MonitoringQueryService } = require('./services/monitoring-query.service');
const { AttendanceService } = require('./services/attendance.service');
const { LegacyStudentService } = require('./services/legacy-student.service');
const { CatalogueService } = require('./services/catalogue.service');
const { LaboratoryRepository } = require('./repositories/laboratory.repository');
const { SubjectRepository } = require('./repositories/subject.repository');
const { LabAssistantRepository } = require('./repositories/lab-assistant.repository');
const { LabAssistantService } = require('./services/lab-assistant.service');

const { createRequireAuth, createRequireStudentAuth, createRequireAssistant } = require('./middleware/require-auth');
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
const { registerHistoryRoutes } = require('./routes/history.routes');
const { registerLegacyStudentRoutes } = require('./routes/legacy-student.routes');
const { registerCatalogueRoutes, registerAssistantAdminRoutes } = require('./routes/catalogue.routes');
const { registerAssistantRoutes } = require('./routes/assistant.routes');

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
  const eventRepo = new EventRepository({ pool });
  const attendanceRepo = new AttendanceRepository({ pool });
  const healthRepo = new HealthRepository({ pool });
  const labDefinitionRepo = new LabDefinitionRepository({ pool });
  const timeAdjustmentRepo = new TimeAdjustmentRepository({ pool });
  const laboratoryRepo = new LaboratoryRepository({ pool });
  const subjectRepo = new SubjectRepository({ pool });
  const assistantRepo = new LabAssistantRepository({ pool });
  const logFiles = new SessionLogFiles({ sessionsDir: config.sessionsDir });

  // --- services ---
  const tokenService = new TokenService({ secret: config.jwtSecret, teacherTtlSeconds: config.teacherTokenTtlSeconds });
  const passwordHasher = new BcryptPasswordHasher({ cost: config.bcryptCost });
  const authService = new AuthService({ teacherRepo, studentRepo, assistantRepo, tokenService, passwordHasher });
  const clock = () => new Date(now());
  // Phase 8: attendance computed with the domain policy (FR-AT) and frozen when a lab ends.
  const attendanceService = new AttendanceService({ attendanceRepo, config, clock });
  // Phase 9A: laboratories and subjects; every new session names one of each.
  const catalogueService = new CatalogueService({ laboratoryRepo, subjectRepo, assistantRepo });
  const labSessionService = new LabSessionService({ labSessionRepo, studentSessionRepo, participationRepo, attendanceService, catalogueService, config, clock });
  const participationService = new ParticipationService({
    authService,
    labSessionRepo,
    participationRepo,
    tokenService,
    subjectRepo,
    config,
    clock: () => new Date(now()),
  });
  const monitoringQueryService = new MonitoringQueryService({
    studentSessionRepo,
    participationRepo,
    eventRepo,
    logFiles,
    config,
    clock,
  });
  // Phase 9C: laboratory-scoped views for Lab Assistants.
  const labAssistantService = new LabAssistantService({
    assistantRepo, laboratoryRepo, labSessionRepo, attendanceService, participationRepo, healthRepo, config, clock,
  });
  const legacyStudentService = new LegacyStudentService({ studentRepo, labSessionRepo, studentSessionRepo, logFiles });
  // Phase 6 (seq-06): server-side expiry of stale connections and ended labs. Created here, started by
  // server.js (never by tests that only build the app).
  const eventIngestionService = new EventIngestionService({ eventRepo, config, clock: () => new Date(now()) });
  const expiryService = new ExpiryService({ participationRepo, attendanceService, config, logger, clock });

  // --- HTTP ---
  // P4-2: correlation ID + access log, security headers, CORS allow-list (SEC-07), explicit body limit.
  const app = express();
  app.locals.expiryService = expiryService;
  app.disable('x-powered-by');
  app.use(createRequestContext({ logger, accessLog: config.accessLog }));
  app.use(securityHeaders);
  // Origins not in the list get no Access-Control-Allow-Origin header. Requests without an Origin
  // header (student agents, curl, server-to-server) are not affected.
  app.use(cors({ origin: [...config.corsOrigins] }));
  // Phase 7: agent event batches may be larger (EVENT_BATCH_MAX_BYTES, FR-ED-09). Parsed here first; the
  // global parser below then skips the already-parsed body. Too large -> 413 BATCH_TOO_LARGE.
  const eventBatchParser = express.json({ limit: config.eventBatchMaxBytes || 524288 });
  app.use('/api/agent/events', (req, res, next) => eventBatchParser(req, res, (err) => {
    if (err && err.type === 'entity.too.large') return next(new AppError(413, 'BATCH_TOO_LARGE', 'Event batch too large'));
    next(err);
  }));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  const requireAuth = createRequireAuth(tokenService);
  const requireStudentAuth = createRequireStudentAuth(tokenService, participationRepo);
  const requireAssistant = createRequireAssistant(tokenService, assistantRepo);

  // P4-8 (SEC-08, D6): one limiter per process for teacher logins.
  const loginRateLimiter = new LoginRateLimiter({ ...config.loginRateLimit, now });
  registerAuthRoutes(app, { authService, requireAuth, loginRateLimiter, logger });
  // Separate limiter for student (agent) logins: the per-login-ID counters must not be shared with
  // teacher logins, otherwise failed agent logins using a teacher's login ID would lock that teacher
  // out of the dashboard (cross-role lockout). Same limits (D6).
  const agentLoginRateLimiter = new LoginRateLimiter({ ...config.loginRateLimit, now });
  registerAgentRoutes(app, {
    participationService,
    eventIngestionService,
    eventBatchMaxCount: config.eventBatchMaxCount || 100,
    requireStudentAuth,
    loginRateLimiter: agentLoginRateLimiter,
    logger,
    now: () => new Date(now()),
  });
  registerHealthRoutes(app, { healthRepo });
  registerMonitoringRoutes(app, { monitoringQueryService, requireAuth, now: () => new Date(now()) });
  registerLabRoutes(app, { labSessionService, labDefinitionRepo, timeAdjustmentRepo, requireAuth, logger });
  registerAttendanceRoutes(app, { attendanceService, requireAuth });
  registerHistoryRoutes(app, { labSessionService, attendanceService, studentRepo, participationRepo, requireAuth });
  registerCatalogueRoutes(app, { catalogueService, requireAuth, logger });
  registerAssistantAdminRoutes(app, { catalogueService, requireAuth, logger });
  // Separate limiter for Lab Assistant logins (no cross-role lockout, as for agent logins).
  const assistantLoginRateLimiter = new LoginRateLimiter({ ...config.loginRateLimit, now });
  registerAssistantRoutes(app, { authService, labAssistantService, requireAssistant, loginRateLimiter: assistantLoginRateLimiter, logger });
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
