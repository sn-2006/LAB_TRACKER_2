'use strict';
// MonitoringEvent hierarchy: template-method validation and polymorphic timeline entries.
// FR-ED-06, PRIV-02, FR-TM-03/04.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  MonitoringEvent, CommandEvent, FileEvent, AgentEvent, TimeInterval, EventType, MAX_COMMAND_LENGTH,
} = require('../../src/domain');

const T = (hms) => new Date(`2026-11-20T${hms}.000Z`);
const window = new TimeInterval(T('10:00:00'), T('12:00:00'));
const base = (o = {}) => ({ eventId: '7b0e3f52-1c2d-4e5f-8a9b-0c1d2e3f4a5b', seq: 1, occurredAt: T('10:30:00'), ...o });
const cmd = (o = {}) => new CommandEvent({ ...base(o), command: 'gcc main.c -o main', cwd: '.', exitCode: 0, shell: 'BASH', ...o });
const file = (o = {}) => new FileEvent({ ...base(o), changeType: 'MODIFIED', relativePath: 'src/main.c', sizeBytes: 412, ...o });

test('MonitoringEvent is abstract', () => {
  assert.throws(() => new MonitoringEvent(base()), (e) => e.code === 'ABSTRACT_CLASS');
});

test('valid command and file events pass validation', () => {
  assert.equal(cmd().validate(window).valid, true);
  assert.equal(file().validate(window).valid, true);
});

test('outside the window beyond tolerance -> OUT_OF_WINDOW; within tolerance -> valid', () => {
  assert.equal(cmd({ occurredAt: T('12:01:01') }).validate(window, 60).code, 'OUT_OF_WINDOW');
  assert.equal(cmd({ occurredAt: T('12:00:59') }).validate(window, 60).valid, true);
  assert.equal(cmd({ occurredAt: T('09:58:59') }).validate(window, 60).code, 'OUT_OF_WINDOW');
});

test('malformed identity fields -> MALFORMED', () => {
  assert.equal(cmd({ eventId: 'not-a-uuid' }).validate(window).code, 'MALFORMED');
  assert.equal(cmd({ seq: -1 }).validate(window).code, 'MALFORMED');
  assert.equal(cmd({ occurredAt: 'garbage' }).validate(window).code, 'MALFORMED');
});

test('command payload: empty, unknown shell, over-long', () => {
  assert.equal(cmd({ command: '' }).validate(window).code, 'MALFORMED');
  assert.equal(cmd({ shell: 'CMD' }).validate(window).code, 'MALFORMED');
  assert.equal(cmd({ command: 'x'.repeat(MAX_COMMAND_LENGTH + 1) }).validate(window).code, 'COMMAND_TOO_LONG');
});

test('file payload rejects paths outside the workspace (PRIV-02)', () => {
  for (const p of ['../etc/passwd', 'src/../../x', '/abs/path', 'C:/Windows/x', 'a\\b', 'a//b', '']) {
    assert.equal(file({ relativePath: p }).validate(window).code, 'PATH_OUTSIDE_WORKSPACE', p);
  }
});

test('file payload rejects unknown change types', () => {
  assert.equal(file({ changeType: 'RENAMED' }).validate(window).code, 'MALFORMED');
});

test('agent event: known kind valid, unknown kind -> UNKNOWN_TYPE', () => {
  assert.equal(new AgentEvent({ ...base(), kind: 'MONITOR_GAP', detail: 'watch_unavailable' }).validate(window).valid, true);
  assert.equal(new AgentEvent({ ...base(), kind: 'REBOOT' }).validate(window).code, 'UNKNOWN_TYPE');
});

test('polymorphism: getType and toTimelineEntry differ per subclass', () => {
  const events = [cmd(), file(), new AgentEvent({ ...base(), kind: 'STARTED' })];
  assert.deepEqual(events.map((e) => e.getType()), [EventType.COMMAND, EventType.FILE, EventType.AGENT]);
  assert.deepEqual(events.map((e) => e.toTimelineEntry().kind), ['command', 'file', 'agent']);
  assert.equal(events[1].toTimelineEntry().text, 'modified src/main.c');
  assert.equal(events[0].toTimelineEntry().exitCode, 0);
});
