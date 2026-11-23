'use strict';
// Phase 9A: several laboratories running at once. The agent passes --lab, or asks the student to choose
// when the server answers 409 LAB_CHOICE_REQUIRED; 403 NOT_ENROLLED is reported clearly.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ApiError } = require('../src/api-client');
const { Authenticator, NotEnrolledError, LoginFailedError } = require('../src/auth');
const { ScriptedIO } = require('../src/terminal-io');
const { AgentConfig, ConfigError } = require('../src/config');

const token = `x.${Buffer.from(JSON.stringify({ sub: 'U1', usn: 'U1' })).toString('base64url')}.y`;
const ok = (labSessionId) => ({
  token, participation_id: 1, connection_id: 2, resumed: false, expires_at: '2099-01-01T00:00:00Z', server_time: new Date().toISOString(),
  lab: { lab_session_id: labSessionId, start_time: '2026-01-01T09:00:00Z', end_time: '2099-01-01T00:00:00Z' },
});
const choiceError = () => new ApiError('fatal', 'Several laboratories are running: choose one', {
  status: 409, code: 'LAB_CHOICE_REQUIRED',
  body: { choices: [
    { lab_id: 1, lab_name: 'CSE Lab 1', subject_name: 'Operating Systems', teacher_name: 'Dr. One' },
    { lab_id: 2, lab_name: 'CSE Lab 2', subject_name: 'DBMS', teacher_name: 'Dr. Two' },
  ] },
});

function fakeApi(responder) {
  const calls = [];
  return { calls, setToken() {}, async login(args) { calls.push(args); return responder(args, calls.length); } };
}

test('409 LAB_CHOICE_REQUIRED: the choices are listed, the chosen lab_id is sent with the same password', async () => {
  const api = fakeApi((args) => { if (args.labId === null) throw choiceError(); return ok(args.labId === 2 ? 20 : 10); });
  const io = new ScriptedIO(['', 'secret-pw', '7', '2']); // login ID default, password, invalid choice, valid choice
  const session = await new Authenticator({ apiClient: api, io }).authenticate({ defaultLoginId: 'alice', client: {} });
  assert.equal(session.labSessionId, 20);
  assert.deepEqual(api.calls.map((c) => [c.loginId, c.password, c.labId]), [['alice', 'secret-pw', null], ['alice', 'secret-pw', 2]]);
  assert.match(io.text, /1\) CSE Lab 1: Operating Systems \(Dr\. One\)/);
  assert.match(io.text, /2\) CSE Lab 2: DBMS/);
  assert.match(io.text, /Please type one of the numbers shown/);
  assert.equal(io.hiddenPrompts, 1, 'the password is asked once');
});

test('--lab is sent on the first request; no choice prompt', async () => {
  const api = fakeApi((args) => ok(args.labId === 2 ? 20 : 10));
  const io = new ScriptedIO(['', 'pw']);
  const session = await new Authenticator({ apiClient: api, io }).authenticate({ defaultLoginId: 'alice', client: {}, labId: 2 });
  assert.deepEqual([session.labSessionId, api.calls.length, api.calls[0].labId], [20, 1, 2]);
});

test('no valid choice after three tries -> LoginFailedError; 403 NOT_ENROLLED -> NotEnrolledError', async () => {
  const api = fakeApi(() => { throw choiceError(); });
  await assert.rejects(new Authenticator({ apiClient: api, io: new ScriptedIO(['', 'pw', 'x', '0', '9']) }).authenticate({ defaultLoginId: 'a', client: {} }), LoginFailedError);
  const refused = fakeApi(() => { throw new ApiError('fatal', 'You are not enrolled in the subject of the running lab session', { status: 403, code: 'NOT_ENROLLED' }); });
  await assert.rejects(new Authenticator({ apiClient: refused, io: new ScriptedIO(['', 'pw']) }).authenticate({ defaultLoginId: 'a', client: {} }), NotEnrolledError);
});

test('--lab option: positive number only', () => {
  assert.equal(AgentConfig.fromEnvAndArgs({ argv: ['--lab', '3'], env: {}, username: 'u' }).labId, 3);
  assert.equal(AgentConfig.fromEnvAndArgs({ argv: [], env: {}, username: 'u' }).labId, null);
  for (const bad of ['0', '-1', 'abc', '1.5']) assert.throws(() => AgentConfig.fromEnvAndArgs({ argv: ['--lab', bad], env: {}, username: 'u' }), ConfigError);
});
