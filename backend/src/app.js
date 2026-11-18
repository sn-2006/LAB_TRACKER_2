'use strict';
// Express application factory and composition root: builds repositories and services with
// constructor injection and registers routes in exactly the same order as the former server.js.
const express = require('express');
const cors = require('cors');

const { TeacherRepository } = require('./repositories/teacher.repository');
const { StudentRepository } = require('./repositories/student.repository');
const { LabSessionRepository } = require('./repositories/lab-session.repository');
const { StudentSessionRepository } = require('./repositories/student-session.repository');
const { AttendanceRepository } = require('./repositories/attendance.repository');
const { HealthRepository } = require('./repositories/health.repository');
const { LabDefinitionRepository } = require('./repositories/lab-definition.repository');
const { TimeAdjustmentRepository } = require('./repositories/time-adjustment.repository');
const { SessionLogFiles } = require('./utils/session-log-files');

const { TokenService } = require('./services/token.service');
const { AuthService } = require('./services/auth.service');
const { LabSessionService } = require('./services/lab-session.service');
const { MonitoringQueryService } = require('./services/monitoring-query.service');
const { AttendanceService } = require('./services/attendance.service');
const { LegacyStudentService } = require('./services/legacy-student.service');

const { createRequireAuth } = require('./middleware/require-auth');
const { registerAuthRoutes } = require('./routes/auth.routes');
const { registerHealthRoutes } = require('./routes/health.routes');
const { registerMonitoringRoutes } = require('./routes/monitoring.routes');
const { registerLabRoutes } = require('./routes/lab.routes');
const { registerAttendanceRoutes } = require('./routes/attendance.routes');
const { registerLegacyStudentRoutes } = require('./routes/legacy-student.routes');

function createApp({ pool, config }) {
  // --- data access ---
  const teacherRepo = new TeacherRepository({ pool });
  const studentRepo = new StudentRepository({ pool });
  const labSessionRepo = new LabSessionRepository({ pool });
  const studentSessionRepo = new StudentSessionRepository({ pool });
  const attendanceRepo = new AttendanceRepository({ pool });
  const healthRepo = new HealthRepository({ pool });
  const labDefinitionRepo = new LabDefinitionRepository({ pool });
  const timeAdjustmentRepo = new TimeAdjustmentRepository({ pool });
  const logFiles = new SessionLogFiles({ sessionsDir: config.sessionsDir });

  // --- services ---
  const tokenService = new TokenService({ secret: config.jwtSecret });
  const authService = new AuthService({ teacherRepo, tokenService });
  const labSessionService = new LabSessionService({ labSessionRepo, studentSessionRepo });
  const monitoringQueryService = new MonitoringQueryService({ studentSessionRepo, logFiles });
  const attendanceService = new AttendanceService({ attendanceRepo });
  const legacyStudentService = new LegacyStudentService({ studentRepo, labSessionRepo, studentSessionRepo, logFiles });

  // --- HTTP ---
  const app = express();
  app.use(cors());
  app.use(express.json());

  const requireAuth = createRequireAuth(tokenService);

  registerAuthRoutes(app, { authService, requireAuth });
  registerHealthRoutes(app, { healthRepo });
  registerMonitoringRoutes(app, { monitoringQueryService, requireAuth });
  registerLabRoutes(app, { labSessionService, labDefinitionRepo, timeAdjustmentRepo, requireAuth });
  registerAttendanceRoutes(app, { attendanceService, requireAuth });
  registerLegacyStudentRoutes(app, { legacyStudentService });

  return app;
}

module.exports = { createApp };
