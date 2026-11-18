'use strict';
// Pure domain model (docs/design/diagrams/cls-domain.puml). No I/O, no Express, no pg.
// Phase 3: implemented and unit-tested, NOT yet wired into request handling (Phases 6 and 9).
module.exports = {
  ...require('./enums'),
  ...require('./errors'),
  ...require('./clock'),
  ...require('./value-objects/time-interval'),
  ...require('./value-objects/client-info'),
  ...require('./value-objects/validation-result'),
  ...require('./user'),
  ...require('./lab'),
  ...require('./lab-session'),
  ...require('./connection'),
  ...require('./participation'),
  ...require('./events/monitoring-event'),
  ...require('./events/command-event'),
  ...require('./events/file-event'),
  ...require('./events/agent-event'),
  ...require('./attendance/attendance-record'),
  ...require('./attendance/attendance-policy'),
  ...require('./attendance/threshold-attendance-policy'),
  ...require('./attendance/present-at-end-policy'),
};
