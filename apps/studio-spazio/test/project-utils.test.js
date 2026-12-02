import assert from "node:assert/strict";
import test from "node:test";
import { buildGanttData, formatDuration, normalizeSpaceSnapshot, taskElapsedMs, taskStatus } from "../src/renderer/project-utils.js";

test("lo stato Kanban resta compatibile con le attività precedenti", () => {
  assert.equal(taskStatus({}), "todo");
  assert.equal(taskStatus({ status: "in-progress" }), "in-progress");
  assert.equal(taskStatus({ status: "in-progress", done: true }), "done");
});

test("normalizza i backup precedenti senza cancellare o rifiutare i dati esistenti", () => {
  const legacy = { notes: [{ id: "note-1" }], tasks: [], events: [], recordings: [], meta: [], attachments: [] };
  const normalized = normalizeSpaceSnapshot(legacy);
  assert.equal(normalized.notes[0].id, "note-1");
  assert.deepEqual(normalized.projects, []);
  assert.deepEqual(normalized.timeEntries, []);
  assert.deepEqual(legacy.notes, [{ id: "note-1" }]);
});

test("rifiuta snapshot con record senza identificativo", () => {
  assert.throws(() => normalizeSpaceSnapshot({ notes: [{}] }), /non validi in notes/);
});

test("il tempo tiene conto del totale salvato e del timer attivo", () => {
  assert.equal(taskElapsedMs({ timeSpentMs: 1200, timerStartedAt: "2026-12-02T10:00:00.000Z" }, Date.parse("2026-12-02T10:00:03.500Z")), 4700);
  assert.equal(taskElapsedMs({ timeSpentMs: 2500 }), 2500);
  assert.equal(taskElapsedMs({ timeSpentMs: 0, timerStartedAt: "data non valida" }, 1000), 0);
});

test("il tempo viene mostrato in minuti e ore", () => {
  assert.equal(formatDuration(59_000), "0 min");
  assert.equal(formatDuration(3_599_000), "59 min");
  assert.equal(formatDuration(3_660_000), "1h 01m");
});

test("il Gantt ignora attività senza date e calcola barre con intervalli inclusivi", () => {
  const gantt = buildGanttData([
    { id: "no-date", title: "Da pianificare" },
    { id: "one-day", title: "Revisione", due: "2026-12-05", done: true },
    { id: "range", title: "Preparazione", startDate: "2026-12-07", due: "2026-12-09", status: "in-progress" }
  ]);
  assert.equal(gantt.rangeStart, "2026-12-05");
  assert.equal(gantt.rangeEnd, "2026-12-18");
  assert.equal(gantt.rows.length, 2);
  assert.equal(gantt.rows[0].status, "done");
  assert.ok(Math.abs(gantt.rows[0].width - 100 / 14) < 1e-10);
  assert.ok(Math.abs(gantt.rows[1].left - 2 * 100 / 14) < 1e-10);
  assert.ok(Math.abs(gantt.rows[1].width - 3 * 100 / 14) < 1e-10);
});
