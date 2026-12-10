const DAY_MS = 24 * 60 * 60 * 1000;
const TASK_STATUSES = new Set(["todo", "in-progress", "done"]);
const SNAPSHOT_STORES = ["notes", "tasks", "events", "recordings", "projects", "timeEntries", "meta", "attachments"];
const OPTIONAL_LEGACY_STORES = new Set(["projects", "timeEntries"]);

const dateDay = value => {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const day = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS;
  return Number.isFinite(day) ? day : null;
};

export function taskStatus(task = {}) {
  if (task.done || task.status === "done") return "done";
  return TASK_STATUSES.has(task.status) ? task.status : "todo";
}

export function normalizeSpaceSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) throw new Error("La copia di Spazio non è valida.");
  const normalized = {};
  for (const name of SNAPSHOT_STORES) {
    const records = snapshot[name] ?? (OPTIONAL_LEGACY_STORES.has(name) ? [] : null);
    if (!Array.isArray(records) || records.some(record => !record || typeof record !== "object" || Array.isArray(record) || record.id == null)) {
      throw new Error(`La copia di Spazio contiene dati non validi in ${name}.`);
    }
    normalized[name] = records;
  }
  return normalized;
}

export function taskElapsedMs(task = {}, now = Date.now()) {
  const stored = Math.max(0, Number(task.timeSpentMs) || 0);
  if (!task.timerStartedAt) return stored;
  const started = Date.parse(task.timerStartedAt);
  return stored + (Number.isFinite(started) ? Math.max(0, now - started) : 0);
}

export function formatDuration(durationMs = 0) {
  const minutes = Math.floor(Math.max(0, Number(durationMs) || 0) / 60_000);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours}h ${String(remainder).padStart(2, "0")}m` : `${minutes} min`;
}

export function buildGanttData(tasks = []) {
  const dated = tasks.flatMap(task => {
    const startDay = dateDay(task.startDate || task.due);
    if (startDay == null) return [];
    const requestedEnd = dateDay(task.due || task.startDate);
    const endDay = requestedEnd == null ? startDay : Math.max(startDay, requestedEnd);
    return [{ task, startDay, endDay }];
  });
  if (!dated.length) return { rangeStart: "", rangeEnd: "", rows: [] };

  const firstDay = Math.min(...dated.map(item => item.startDay));
  const lastDay = Math.max(...dated.map(item => item.endDay));
  const dayCount = Math.max(14, lastDay - firstDay + 1);
  const rangeEndDay = firstDay + dayCount - 1;
  const toISO = day => new Date(day * DAY_MS).toISOString().slice(0, 10);
  const rows = dated.map(({ task, startDay, endDay }) => {
    const left = ((startDay - firstDay) / dayCount) * 100;
    const span = ((endDay - startDay + 1) / dayCount) * 100;
    return {
      id: task.id,
      title: task.title || "Attività senza titolo",
      startDate: toISO(startDay),
      endDate: toISO(endDay),
      left,
      width: Math.min(100 - left, Math.max(4, span)),
      status: taskStatus(task)
    };
  });
  return { rangeStart: toISO(firstDay), rangeEnd: toISO(rangeEndDay), rows };
}
