// Time helpers for the dashboard (pure; unit-tested in frontend/test).

const pad = (n) => String(n).padStart(2, '0');

// 3725 -> "01:02:05"
export function formatHms(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

// Minutes as "1 h 05 min" / "42 min" (attendance).
export function formatMinutes(seconds) {
  const m = Math.floor((seconds || 0) / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${pad(m % 60)} min` : `${m} min`;
}

// FR-TM-08 / TD-19: the schedule form defaults to the teacher's LOCAL date (the former code used the UTC
// date from toISOString, wrong around midnight) and the next 5-minute slot.
export function nextFiveMinuteSlot(now = new Date()) {
  const d = new Date(now.getTime());
  d.setSeconds(0, 0);
  d.setMinutes(Math.floor(d.getMinutes() / 5) * 5 + 5);
  return d;
}

export function localDateInput(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function localTimeInput(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function scheduleDefaults(now = new Date()) {
  const slot = nextFiveMinuteSlot(now);
  return { date: localDateInput(slot), time: localTimeInput(slot) };
}

// Local date + time inputs -> ISO instant (UTC) for the API.
// Strict: V8's Date parser accepts out-of-range text such as "2026-13-45T99:99", so the fields are checked.
export function scheduledStartIso(dateStr, timeStr) {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  const tm = /^(\d{2}):(\d{2})$/.exec(String(timeStr || ''));
  if (!dm || !tm) return null;
  const [y, mo, day, h, mi] = [dm[1], dm[2], dm[3], tm[1], tm[2]].map(Number);
  const d = new Date(y, mo - 1, day, h, mi, 0, 0);
  if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== day || d.getHours() !== h || d.getMinutes() !== mi) return null;
  return d.toISOString();
}

export function formatClock(iso) {
  if (!iso) return '–';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDateTime(iso) {
  if (!iso) return '–';
  return new Date(iso).toLocaleString([], { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}
