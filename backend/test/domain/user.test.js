'use strict';
// User hierarchy; FR-TA-02, SEC-02 (hash never exposed), deviation V1 (injected hasher).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { User, Teacher, Student, Role, FixedClock, SystemClock } = require('../../src/domain');

const fakeHasher = { compare: async (plain, hash) => hash === `hashed:${plain}` };
const teacher = () => new Teacher({ teacherId: 1, teacherCode: 'T900', loginId: 'teacher.demo', name: 'Demo Teacher', passwordHash: 'hashed:right' });
const student = () => new Student({ usn: '1XX24CS901', loginId: 'demo_student1', name: 'Demo Student One', passwordHash: 'hashed:pw' });

test('User is abstract', () => {
  assert.throws(() => new User({ loginId: 'x' }), (e) => e.code === 'ABSTRACT_CLASS');
});

test('role and id per subclass (polymorphism)', () => {
  assert.deepEqual([teacher().getRole(), teacher().getId()], [Role.TEACHER, '1']);
  assert.deepEqual([student().getRole(), student().getId()], [Role.STUDENT, '1XX24CS901']);
});

test('verifyPassword delegates to the injected hasher', async () => {
  assert.equal(await teacher().verifyPassword('right', fakeHasher), true);
  assert.equal(await teacher().verifyPassword('wrong', fakeHasher), false);
});

test('verifyPassword is false without a stored hash or with an empty password', async () => {
  const noHash = new Student({ usn: '1XX24CS902', loginId: 'demo_student2' });
  assert.equal(await noHash.verifyPassword('anything', fakeHasher), false);
  assert.equal(await teacher().verifyPassword('', fakeHasher), false);
});

test('the password hash never leaves the object (claims, JSON, keys)', () => {
  const t = teacher();
  assert.deepEqual(t.toClaims(), { sub: '1', role: Role.TEACHER, login_id: 'teacher.demo', name: 'Demo Teacher' });
  assert.ok(!JSON.stringify(t).includes('hashed:'));
  assert.ok(!JSON.stringify(t.toClaims()).includes('hashed:'));
});

test('student is active by default and can be inactive', () => {
  assert.equal(student().isActive(), true);
  assert.equal(new Student({ usn: '1XX24CS903', loginId: 's3', active: false }).isActive(), false);
});

test('required identifiers are enforced', () => {
  assert.throws(() => new Student({ loginId: 'x' }), (e) => e.code === 'USN_REQUIRED');
  assert.throws(() => new Teacher({ teacherId: 2 }), (e) => e.code === 'LOGIN_ID_REQUIRED');
});

test('FixedClock is deterministic and advances; SystemClock returns now', () => {
  const c = new FixedClock('2026-11-20T10:00:00.000Z');
  c.advance(90);
  assert.deepEqual(c.now(), new Date('2026-11-20T10:01:30.000Z'));
  assert.ok(Math.abs(new SystemClock().now().getTime() - Date.now()) < 1000);
});
