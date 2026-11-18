'use strict';
// Enumerations of the domain model (docs/design/diagrams/cls-domain.puml).

const freeze = (values) => Object.freeze(Object.fromEntries(values.map((v) => [v, v])));

const Role = freeze(['TEACHER', 'STUDENT']);
const LabSessionState = freeze(['SCHEDULED', 'ACTIVE', 'ENDED', 'CANCELLED']);
const ConnectionState = freeze(['ACTIVE', 'STALE', 'CLOSED']);
const CloseReason = freeze(['STUDENT_EXIT', 'SUPERSEDED', 'HEARTBEAT_TIMEOUT', 'LAB_ENDED', 'TEACHER_ENDED']);
const AttendanceStatus = freeze(['PRESENT', 'LATE', 'PARTIAL', 'ABSENT']);
const FileChangeType = freeze(['BASELINE', 'CREATED', 'MODIFIED', 'DELETED']);
const EventType = freeze(['COMMAND', 'FILE', 'AGENT']);
const ShellType = freeze(['BASH', 'POWERSHELL']);
const AgentEventKind = freeze(['STARTED', 'STOPPED', 'MONITOR_GAP']);

const isOneOf = (enumeration, value) => Object.prototype.hasOwnProperty.call(enumeration, value);

module.exports = {
  Role, LabSessionState, ConnectionState, CloseReason, AttendanceStatus,
  FileChangeType, EventType, ShellType, AgentEventKind, isOneOf,
};
