// Monitoring view helpers (pure; unit-tested in frontend/test).

// Incremental timeline (FR-TM-05): add newly received events, drop repeats, keep capture order.
export function mergeEvents(existing, incoming) {
  const byId = new Map(existing.map((e) => [e.event_id, e]));
  for (const e of incoming) byId.set(e.event_id, e);
  return [...byId.values()].sort((a, b) =>
    (a.occurred_at < b.occurred_at ? -1 : a.occurred_at > b.occurred_at ? 1 : (a.seq || 0) - (b.seq || 0)));
}

// Splits a timeline into commands, files grouped by full workspace path (FR-TM-04) and gaps (FR-TM-06).
export function splitTimeline(events) {
  const commands = [];
  const files = new Map();
  const notes = [];
  for (const e of events) {
    if (e.type === 'command.executed') commands.push(e);
    else if (e.type && e.type.startsWith('file.')) {
      const path = e.data && e.data.path;
      if (!files.has(path)) files.set(path, []);
      files.get(path).push(e);
    } else notes.push(e);
  }
  return {
    commands,
    files: [...files.entries()].map(([path, list]) => ({ path, events: list, last: list[list.length - 1] }))
      .sort((a, b) => a.path.localeCompare(b.path)),
    notes,
  };
}

export const FILE_EVENT_LABEL = Object.freeze({
  'file.baseline': 'present at start', 'file.created': 'created', 'file.modified': 'modified', 'file.deleted': 'deleted',
});

// FR-TM-02: connection status shown on the card.
export function connectionLabel(state) {
  if (state === 'STALE') return { text: 'Connection lost', tone: 'warn' };
  if (state === 'ACTIVE') return { text: 'Active', tone: 'ok' };
  return { text: 'Active (legacy)', tone: 'ok' };
}

// TD-20: the search box filters by USN or name (case-insensitive).
export function filterSessions(sessions, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return sessions;
  return sessions.filter((s) => String(s.usn || '').toLowerCase().includes(q) || String(s.name || '').toLowerCase().includes(q));
}

export function attendanceCounts(records) {
  const counts = { present: 0, late: 0, partial: 0, absent: 0 };
  for (const r of records) if (r.status in counts) counts[r.status] += 1;
  return counts;
}

export function formatBytes(n) {
  if (n === null || n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// Legacy flat-file log of the old start_lab.sh flow (FR-TM-09, read-only). TD-21: grouped by the FULL path
// (the former parser keyed by file name and merged different files with the same name).
export function parseFileLogs(rawLogs) {
  if (!rawLogs) return [];
  const filesMap = new Map();
  let current = null;
  let buffer = [];
  let capturing = false;
  for (const line of rawLogs.split('\n')) {
    if (line.startsWith('----- CONTENT START -----')) { capturing = true; buffer = []; continue; }
    if (line.startsWith('----- CONTENT END -----')) {
      capturing = false;
      if (current) current.content = buffer.join('\n').trim();
      continue;
    }
    if (capturing) { buffer.push(line); continue; }
    const m = line.match(/^(CREATED|MODIFIED|DELETED):\s*(.+)$/);
    if (m) {
      const path = m[2].trim();
      if (!filesMap.has(path)) filesMap.set(path, { file: path, events: [] });
      current = { type: m[1].toLowerCase(), content: '' };
      filesMap.get(path).events.push(current);
    }
  }
  return [...filesMap.values()];
}

// FR-TM-02 "disconnected": joined the running lab (provisional attendance record with connections) but no open
// connection now. Derived from the polled attendance of the CURRENT lab; nothing for other labs.
export function disconnectedStudents(records, sessions, currentLabId) {
  if (!currentLabId || !Array.isArray(records)) return [];
  const connected = new Set(sessions.map((s) => s.usn));
  return records
    .filter((r) => r.lab_session_id === currentLabId && r.connection_count > 0 && !connected.has(r.usn))
    .map((r) => ({ usn: r.usn, name: r.name, last_seen_at: r.last_seen_at }));
}
