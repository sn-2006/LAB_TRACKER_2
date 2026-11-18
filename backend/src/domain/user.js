'use strict';
// User hierarchy (cls-domain.puml): abstract User <- Teacher, Student.
// Deviation V1: verifyPassword is asynchronous and receives a PasswordHasher ({ compare(plain, hash) })
// so the domain stays free of libraries (bcrypt is injected in Phase 4).
const { Role } = require('./enums');
const { DomainError } = require('./errors');

class User {
  #loginId;
  #name;
  #passwordHash;

  constructor({ loginId, name = null, passwordHash = null }) {
    if (new.target === User) throw new DomainError('ABSTRACT_CLASS', 'User is abstract');
    if (!loginId) throw new DomainError('LOGIN_ID_REQUIRED');
    this.#loginId = loginId;
    this.#name = name;
    this.#passwordHash = passwordHash;
  }

  get loginId() { return this.#loginId; }
  get name() { return this.#name; }

  getId() { throw new DomainError('NOT_IMPLEMENTED', 'getId must be implemented by subclasses'); }
  getRole() { throw new DomainError('NOT_IMPLEMENTED', 'getRole must be implemented by subclasses'); }

  // The hash itself never leaves the object.
  async verifyPassword(plain, hasher) {
    if (!this.#passwordHash || typeof plain !== 'string' || plain.length === 0) return false;
    return (await hasher.compare(plain, this.#passwordHash)) === true;
  }

  toClaims() {
    return { sub: this.getId(), role: this.getRole(), login_id: this.#loginId, name: this.#name };
  }
}

class Teacher extends User {
  #teacherId;
  #teacherCode;
  #email;

  constructor({ teacherId, teacherCode = null, email = null, ...rest }) {
    super(rest);
    this.#teacherId = teacherId;
    this.#teacherCode = teacherCode;
    this.#email = email;
  }

  get teacherId() { return this.#teacherId; }
  get teacherCode() { return this.#teacherCode; }
  get email() { return this.#email; }

  getId() { return String(this.#teacherId); }
  getRole() { return Role.TEACHER; }
}

class Student extends User {
  #usn;
  #collegeEmail;
  #active;

  constructor({ usn, collegeEmail = null, active = true, ...rest }) {
    super(rest);
    if (!usn) throw new DomainError('USN_REQUIRED');
    this.#usn = usn;
    this.#collegeEmail = collegeEmail;
    this.#active = active;
  }

  get usn() { return this.#usn; }
  get collegeEmail() { return this.#collegeEmail; }

  getId() { return this.#usn; }
  getRole() { return Role.STUDENT; }
  isActive() { return this.#active === true; }
}

module.exports = { User, Teacher, Student };
