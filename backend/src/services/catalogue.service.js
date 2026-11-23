'use strict';
// Laboratory and subject management (Phase 9A; design class: CatalogueService).
//   laboratories  list / create / update (name, department, location, in_service)
//   subjects      list / create / update (code, name, active) and enrolment (expected cohort, Phase 9B)
// Input is validated here as well as in the routes, so the CLI and the routes share one rule set.
// Unique-name conflicts from PostgreSQL (23505) become 409 DUPLICATE.
const { AppError } = require('../http/app-error');

const UNIQUE_VIOLATION = '23505';
const SUBJECT_CODE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,19}$/;
const MAX_ENROLLMENT = 1000;

const text = (value, field, max, { required = false } = {}) => {
  if (value === undefined) {
    if (required) throw new AppError(400, 'VALIDATION', `${field} is required`);
    return undefined;
  }
  if (value === null && !required) return null;
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > max) {
    throw new AppError(400, 'VALIDATION', `${field} must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
};

const flag = (value, field) => {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new AppError(400, 'VALIDATION', `${field} must be true or false`);
  return value;
};

async function guardDuplicate(work, what) {
  try {
    return await work();
  } catch (error) {
    if (error && error.code === UNIQUE_VIOLATION) throw new AppError(409, 'DUPLICATE', `A ${what} with this name already exists`);
    throw error;
  }
}

class CatalogueService {
  #labRepo;
  #subjectRepo;
  #assistantRepo;

  constructor({ laboratoryRepo, subjectRepo, assistantRepo = null }) {
    this.#labRepo = laboratoryRepo;
    this.#subjectRepo = subjectRepo;
    this.#assistantRepo = assistantRepo;
  }

  listLaboratories({ includeInactive = true } = {}) { return this.#labRepo.list({ includeInactive }); }

  async getLaboratory(labId) { return this.#labRepo.findById(labId); }

  createLaboratory(body = {}) {
    const fields = {
      labName: text(body.lab_name, 'lab_name', 100, { required: true }),
      department: text(body.department, 'department', 100) ?? null,
      location: text(body.location, 'location', 100) ?? null,
    };
    return guardDuplicate(() => this.#labRepo.create(fields), 'laboratory');
  }

  async updateLaboratory(labId, body = {}) {
    if (body.lab_name === null) throw new AppError(400, 'VALIDATION', 'lab_name cannot be empty');
    const fields = {
      labName: text(body.lab_name, 'lab_name', 100),
      department: text(body.department, 'department', 100),
      location: text(body.location, 'location', 100),
      inService: flag(body.in_service, 'in_service'),
    };
    const row = await guardDuplicate(() => this.#labRepo.update(labId, fields), 'laboratory');
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Laboratory not found');
    return row;
  }

  listSubjects({ includeInactive = true } = {}) { return this.#subjectRepo.list({ includeInactive }); }

  #code(value, required) {
    const code = text(value, 'subject_code', 20, { required });
    if (code !== undefined && !SUBJECT_CODE.test(code)) {
      throw new AppError(400, 'VALIDATION', 'subject_code: letters, digits, space, "_", "." or "-" (at most 20)');
    }
    return code;
  }

  createSubject(body = {}) {
    const fields = { subjectCode: this.#code(body.subject_code, true), subjectName: text(body.subject_name, 'subject_name', 100, { required: true }) };
    return guardDuplicate(() => this.#subjectRepo.create(fields), 'subject');
  }

  async updateSubject(subjectId, body = {}) {
    if (body.subject_code === null || body.subject_name === null) throw new AppError(400, 'VALIDATION', 'subject_code and subject_name cannot be empty');
    const fields = {
      subjectCode: this.#code(body.subject_code, false),
      subjectName: text(body.subject_name, 'subject_name', 100),
      isActive: flag(body.is_active, 'is_active'),
    };
    const row = await guardDuplicate(() => this.#subjectRepo.update(subjectId, fields), 'subject');
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Subject not found');
    return row;
  }

  async listEnrolled(subjectId) {
    if (!(await this.#subjectRepo.findById(subjectId))) throw new AppError(404, 'NOT_FOUND', 'Subject not found');
    return this.#subjectRepo.listEnrolled(subjectId);
  }

  // Replaces the expected cohort of a subject. An empty list means "open subject" (all active students).
  async setEnrollment(subjectId, usns) {
    if (!Array.isArray(usns) || usns.length > MAX_ENROLLMENT || !usns.every((u) => typeof u === 'string' && u.length > 0 && u.length <= 32)) {
      throw new AppError(400, 'VALIDATION', `usns must be an array of at most ${MAX_ENROLLMENT} USNs (strings up to 32 characters)`);
    }
    if (!(await this.#subjectRepo.findById(subjectId))) throw new AppError(404, 'NOT_FOUND', 'Subject not found');
    const unique = [...new Set(usns)];
    const { unknown } = await this.#subjectRepo.replaceEnrollment(subjectId, unique);
    if (unknown.length > 0) {
      throw new AppError(400, 'UNKNOWN_STUDENTS', `${unknown.length} USN(s) are not registered students`, { extraBody: { unknown: unknown.slice(0, 50) } });
    }
    return this.#subjectRepo.listEnrolled(subjectId);
  }

  // ---- Lab Assistant assignment (Phase 9C; accounts are created with the CLI) ----
  listAssistants() { return this.#assistantRepo.list(); }

  // Moves an assistant to a laboratory; the laboratory must not have another active assistant (409).
  async assignAssistant(assistantId, labId) {
    if (!(await this.#labRepo.findById(labId))) throw new AppError(404, 'LAB_NOT_FOUND', 'Laboratory not found');
    let row;
    try {
      row = await this.#assistantRepo.assign(assistantId, labId);
    } catch (error) {
      if (error && error.code === UNIQUE_VIOLATION) throw new AppError(409, 'LAB_HAS_ASSISTANT', 'This laboratory already has an active Lab Assistant');
      throw error;
    }
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Lab Assistant not found');
    return row;
  }

  async setAssistantActive(assistantId, active) {
    if (typeof active !== 'boolean') throw new AppError(400, 'VALIDATION', 'is_active must be true or false');
    let row;
    try {
      row = await this.#assistantRepo.setActive(assistantId, active);
    } catch (error) {
      if (error && error.code === UNIQUE_VIOLATION) throw new AppError(409, 'LAB_HAS_ASSISTANT', 'This laboratory already has an active Lab Assistant');
      throw error;
    }
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Lab Assistant not found');
    return row;
  }

  // Used by LabSessionService: a new session needs a laboratory in service and an active subject.
  async requireSelectable(labId, subjectId) {
    const [lab, subject] = await Promise.all([this.#labRepo.findById(labId), this.#subjectRepo.findById(subjectId)]);
    if (!lab) throw new AppError(404, 'LAB_NOT_FOUND', 'Laboratory not found');
    if (!lab.in_service) throw new AppError(409, 'LAB_NOT_IN_SERVICE', 'Laboratory is not in service');
    if (!subject) throw new AppError(404, 'SUBJECT_NOT_FOUND', 'Subject not found');
    if (!subject.is_active) throw new AppError(409, 'SUBJECT_INACTIVE', 'Subject is not active');
    return { lab, subject };
  }
}

module.exports = { CatalogueService };
