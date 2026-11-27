'use strict';
// Lab Assistant views (Phase 9C; design class: LabAssistantService). Laboratory isolation is enforced HERE:
// every operation receives the assistant context { assistant_id, lab_id } built by the authentication
// middleware from the CURRENT database record (not from the token), and every query is restricted to that
// lab_id. A session of another laboratory is answered exactly like a missing one (404), so assistants
// cannot probe other laboratories. Assistants see attendance and connectivity, not command timelines.
const { AppError } = require('../http/app-error');

const STATE = Object.freeze({ ACTIVE: 'active', STALE: 'stale', DISCONNECTED: 'disconnected' });

function requireContext(ctx) {
  if (!ctx || !Number.isInteger(ctx.lab_id) || !Number.isInteger(ctx.assistant_id)) {
    throw new AppError(403, 'FORBIDDEN_ROLE', 'Forbidden');
  }
}

class LabAssistantService {
  #assistantRepo;
  #laboratoryRepo;
  #labSessionRepo;
  #attendanceService;
  #participationRepo;
  #healthRepo;
  #config;
  #clock;

  constructor({ assistantRepo, laboratoryRepo, labSessionRepo, attendanceService, participationRepo, healthRepo, config = {}, clock = () => new Date() }) {
    this.#assistantRepo = assistantRepo;
    this.#laboratoryRepo = laboratoryRepo;
    this.#labSessionRepo = labSessionRepo;
    this.#attendanceService = attendanceService;
    this.#participationRepo = participationRepo;
    this.#healthRepo = healthRepo;
    this.#config = config;
    this.#clock = clock;
  }

  async getLaboratory(ctx) {
    requireContext(ctx);
    const lab = await this.#laboratoryRepo.findById(ctx.lab_id);
    if (!lab) throw new AppError(404, 'NOT_FOUND', 'Laboratory not found');
    const live = await this.#labSessionRepo.listLive(this.#clock(), { labId: ctx.lab_id });
    return { laboratory: lab, current: live.find((s) => s.running) || null, upcoming: live.filter((s) => !s.running) };
  }

  async listSessions(ctx, { limit = 20, offset = 0 } = {}) {
    requireContext(ctx);
    return this.#labSessionRepo.listOccurrences({ limit, offset, now: this.#clock(), labId: ctx.lab_id });
  }

  // Session detail with participants and attendance, only for sessions of the assistant's laboratory.
  async getSession(ctx, labSessionId) {
    requireContext(ctx);
    const session = await this.#labSessionRepo.findById(labSessionId);
    if (!session || session.lab_id !== ctx.lab_id) throw new AppError(404, 'NOT_FOUND', 'Lab session not found');
    const [attendance, participants] = await Promise.all([
      this.#attendanceService.getAttendance(labSessionId),
      this.#participationRepo.findBySession(labSessionId),
    ]);
    return {
      session,
      attendance,
      participants: participants.map((p) => ({
        participation_id: p.participation_id, usn: p.usn, name: p.name, first_joined_at: p.first_joined_at,
        last_seen_at: p.last_seen_at, closed_at: p.closed_at,
      })),
    };
  }

  async listSubjects(ctx) {
    requireContext(ctx);
    return this.#assistantRepo.listSubjectsConducted(ctx.lab_id);
  }

  // Workstation and agent connectivity of the laboratory's running session(s).
  async getConnectivity(ctx) {
    requireContext(ctx);
    const now = this.#clock();
    const staleMs = (this.#config.heartbeatStaleSeconds || 30) * 1000;
    const rows = await this.#assistantRepo.listWorkstations(ctx.lab_id, now);
    const workstations = rows.map((r) => {
      let state = STATE.DISCONNECTED;
      if (r.connection_id && !r.logout_time) {
        state = now.getTime() - new Date(r.last_seen_at).getTime() > staleMs ? STATE.STALE : STATE.ACTIVE;
      }
      return {
        usn: r.usn, name: r.name, lab_session_id: r.lab_session_id, workstation: r.client_host || null,
        platform: r.client_platform || null, agent_version: r.agent_version || null, state,
        last_seen_at: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
        close_reason: r.close_reason ? String(r.close_reason).toLowerCase() : null,
      };
    });
    const counts = { active: 0, stale: 0, disconnected: 0 };
    for (const w of workstations) counts[w.state] += 1;
    return { server_time: now.toISOString(), counts, workstations };
  }

  // Laboratory system health: server and database reachability, agent connectivity and event flow.
  async getHealth(ctx) {
    requireContext(ctx);
    const now = this.#clock();
    let database = { status: 'ok', latency_ms: null };
    const t0 = Date.now();
    try {
      await this.#healthRepo.now();
      database.latency_ms = Date.now() - t0;
    } catch {
      database = { status: 'error', latency_ms: null };
    }
    const [connectivity, activity, live] = await Promise.all([
      this.getConnectivity(ctx),
      this.#assistantRepo.eventActivity(ctx.lab_id, now),
      this.#labSessionRepo.listLive(now, { labId: ctx.lab_id, runningOnly: true }),
    ]);
    const versions = [...new Set(connectivity.workstations.map((w) => w.agent_version).filter(Boolean))].sort();
    return {
      server: { status: 'ok', time: now.toISOString() },
      database,
      session_running: live.length > 0,
      workstations: connectivity.counts,
      agent_versions: versions,
      last_event_at: activity && activity.last_event_at ? new Date(activity.last_event_at).toISOString() : null,
      monitoring_gaps_last_hour: activity ? activity.gaps_last_hour : 0,
      thresholds: { heartbeat_stale_seconds: this.#config.heartbeatStaleSeconds || 30, reconnect_grace_seconds: this.#config.reconnectGraceSeconds || 300 },
    };
  }

  async updateLaboratory(ctx, { labName, inService } = {}) {
    requireContext(ctx);
    const existing = await this.#laboratoryRepo.findById(ctx.lab_id);
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Laboratory not found');
    const updated = await this.#laboratoryRepo.update(ctx.lab_id, {
      labName: labName !== undefined ? labName.trim() : undefined,
      inService: inService !== undefined ? Boolean(inService) : undefined,
    });
    return updated;
  }
}

module.exports = { LabAssistantService, STATE };
