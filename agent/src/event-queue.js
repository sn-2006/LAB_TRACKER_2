'use strict';
// Durable local event queue (design class: EventQueue; monitoring-agent-design §4; FR-ED-02/11, PRIV-08).
// One directory per student and lab occurrence:
//   queue.jsonl     every captured event, appended and fsync'ed BEFORE it can be sent
//   acked.txt       ids acknowledged by the server (accepted or duplicate), appended and fsync'ed
//   rejected.jsonl  events the server rejected, with the reason (diagnostics; never re-sent)
// Restart: pending = queue.jsonl minus acked ids, in capture order, so unacknowledged events are re-sent
// with the SAME event_id (the server deduplicates). A torn last line (crash during append) is skipped.
// Compaction rewrites queue.jsonl with the pending events only (temp file + rename) and empties acked.txt.
// Files are created readable by the student only (0600, directory 0700) where the OS supports it.
const fs = require('fs');
const path = require('path');

const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

function appendDurably(file, text) {
  const fd = fs.openSync(file, 'a', FILE_MODE);
  try {
    fs.writeSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

class EventQueue {
  #dir;
  #queueFile;
  #ackFile;
  #rejectedFile;
  #pending = [];        // [{ event, bytes }]
  #ackedSinceCompaction = 0;
  #compactThreshold;

  constructor({ dir, compactThreshold = 200 }) {
    this.#dir = dir;
    this.#queueFile = path.join(dir, 'queue.jsonl');
    this.#ackFile = path.join(dir, 'acked.txt');
    this.#rejectedFile = path.join(dir, 'rejected.jsonl');
    this.#compactThreshold = compactThreshold;
  }

  get dir() { return this.#dir; }
  get pendingCount() { return this.#pending.length; }
  get isEmpty() { return this.#pending.length === 0; }

  // Loads leftover events. Returns { recovered, corruptLines }.
  open() {
    fs.mkdirSync(this.#dir, { recursive: true, mode: DIR_MODE });
    const acked = new Set(fs.existsSync(this.#ackFile)
      ? fs.readFileSync(this.#ackFile, 'utf8').split('\n').filter(Boolean) : []);
    let corruptLines = 0;
    const seen = new Set();
    this.#pending = [];
    if (fs.existsSync(this.#queueFile)) {
      for (const line of fs.readFileSync(this.#queueFile, 'utf8').split('\n')) {
        if (!line) continue;
        let event;
        try { event = JSON.parse(line); } catch { corruptLines++; continue; }
        if (!event || typeof event.event_id !== 'string') { corruptLines++; continue; }
        if (acked.has(event.event_id) || seen.has(event.event_id)) continue;
        seen.add(event.event_id);
        this.#pending.push({ event, bytes: Buffer.byteLength(line, 'utf8') });
      }
    }
    this.#ackedSinceCompaction = acked.size;
    if (corruptLines > 0 || acked.size > 0) this.compact();
    return { recovered: this.#pending.length, corruptLines };
  }

  enqueue(events) {
    const list = events.filter(Boolean);
    if (list.length === 0) return 0;
    const lines = list.map((e) => JSON.stringify(e));
    appendDurably(this.#queueFile, lines.map((l) => `${l}\n`).join(''));
    list.forEach((event, i) => this.#pending.push({ event, bytes: Buffer.byteLength(lines[i], 'utf8') }));
    return list.length;
  }

  // Oldest pending events, at most maxCount and maxBytes (always at least one event if any is pending).
  nextBatch(maxCount, maxBytes) {
    const batch = [];
    let bytes = 0;
    for (const { event, bytes: b } of this.#pending) {
      if (batch.length >= maxCount) break;
      if (batch.length > 0 && bytes + b + 1 > maxBytes) break;
      batch.push(event);
      bytes += b + 1;
    }
    return batch;
  }

  acknowledge(eventIds) {
    const ids = new Set(eventIds);
    if (ids.size === 0) return 0;
    const before = this.#pending.length;
    this.#pending = this.#pending.filter(({ event }) => !ids.has(event.event_id));
    const removed = before - this.#pending.length;
    if (removed === 0) return 0;
    appendDurably(this.#ackFile, [...ids].map((id) => `${id}\n`).join(''));
    this.#ackedSinceCompaction += removed;
    if (this.#ackedSinceCompaction >= this.#compactThreshold) this.compact();
    return removed;
  }

  // rejections: [{ event_id, reason }]. The events are kept in rejected.jsonl and removed from the queue.
  reject(rejections, at = new Date()) {
    const byId = new Map(this.#pending.map(({ event }) => [event.event_id, event]));
    const lines = rejections.filter((r) => byId.has(r.event_id))
      .map((r) => JSON.stringify({ rejected_at: at.toISOString(), reason: r.reason, event: byId.get(r.event_id) }));
    if (lines.length === 0) return 0;
    appendDurably(this.#rejectedFile, lines.map((l) => `${l}\n`).join(''));
    return this.acknowledge(rejections.map((r) => r.event_id));
  }

  compact() {
    const tmp = `${this.#queueFile}.tmp`;
    const fd = fs.openSync(tmp, 'w', FILE_MODE);
    try {
      fs.writeSync(fd, this.#pending.map(({ event }) => `${JSON.stringify(event)}\n`).join(''));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.#queueFile);
    fs.writeFileSync(this.#ackFile, '', { mode: FILE_MODE });
    this.#ackedSinceCompaction = 0;
  }
}

module.exports = { EventQueue };
