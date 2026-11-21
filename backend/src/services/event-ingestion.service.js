'use strict';
// Agent event ingestion (design class: EventIngestionService; seq-02; FR-ED-04..09, SEC-05).
//   - student, participation and connection come from the verified token only (claims), never the body
//   - each envelope is validated; invalid ones are rejected with a reason and never retried by the agent
//   - window: occurred_at must lie in [participation first join - tolerance, lab end + tolerance].
//     The lower bound is the participation start (not the connection login) so that events captured before
//     a reconnection and delivered afterwards are kept (FR-ED-10, design §4.6)
//   - valid events are stored idempotently (UUID event_id); re-sent ones are reported as duplicates
const { AppError } = require('../http/app-error');
const { validateEnvelope } = require('../validation/event-schema');

class EventIngestionService {
  #eventRepo;
  #config;
  #clock;

  constructor({ eventRepo, config = {}, clock = () => new Date() }) {
    this.#eventRepo = eventRepo;
    this.#config = config;
    this.#clock = clock;
  }

  // Returns { accepted: [id], duplicate: [id], rejected: [{ event_id, reason }] } in input order.
  async ingest({ claims, events, receivedAt = this.#clock() }) {
    const context = await this.#eventRepo.findIngestionContext(claims.connection_id);
    if (!context || context.participation_id !== claims.participation_id) {
      // The token's binding does not match the stored connection: treat as revoked.
      throw new AppError(401, 'REVOKED', 'Connection has been closed or superseded', { extraBody: { close_reason: null } });
    }

    const toleranceMs = (this.#config.eventWindowToleranceSeconds ?? 60) * 1000;
    const windowStart = new Date(context.first_joined_at).getTime() - toleranceMs;
    const windowEnd = new Date(context.lab_end).getTime() + toleranceMs;

    const rejected = [];
    const valid = [];
    const seen = new Set();
    const batchDuplicates = [];
    for (const envelope of events) {
      const result = validateEnvelope(envelope);
      if (!result.ok) { rejected.push({ event_id: result.eventId, reason: result.reason }); continue; }
      const e = result.event;
      const t = e.occurredAt.getTime();
      if (t < windowStart || t > windowEnd) { rejected.push({ event_id: e.eventId, reason: 'OUT_OF_WINDOW' }); continue; }
      if (seen.has(e.eventId)) { batchDuplicates.push(e.eventId); continue; }
      seen.add(e.eventId);
      valid.push(e);
    }

    const { inserted, duplicates } = await this.#eventRepo.insertIgnoringDuplicates(valid, {
      connectionId: context.connection_id,
      participationId: context.participation_id,
      receivedAt,
    });

    return {
      accepted: valid.filter((e) => inserted.has(e.eventId)).map((e) => e.eventId),
      duplicate: [...valid.filter((e) => duplicates.has(e.eventId)).map((e) => e.eventId), ...batchDuplicates],
      rejected,
    };
  }
}

module.exports = { EventIngestionService };
