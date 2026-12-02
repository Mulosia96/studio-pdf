import assert from "node:assert/strict";
import test from "node:test";
import {
  HISTORY_TOTAL_BYTES,
  HISTORY_VERSION_BYTES,
  HISTORY_VERSION_LIMIT,
  estimateHistoryBytes,
  historyFingerprint,
  planHistoryRetention
} from "../src/renderer/history-utils.js";

test("stima anche i Blob annidati nello snapshot", () => {
  const snapshot = { attachments: [{ blob: new Blob(["immagine".repeat(100)]) }] };
  assert.ok(estimateHistoryBytes(snapshot) >= 800);
});

test("non archivia una singola versione sopra il limite", () => {
  const plan = planHistoryRetention([], {
    sizeBytes: HISTORY_VERSION_BYTES + 1,
    fingerprint: "too-large"
  });
  assert.equal(plan.accepted, false);
  assert.deepEqual(plan.deleteIds, []);
});

test("mantiene al massimo 20 versioni rimuovendo le più vecchie", () => {
  const versions = Array.from({ length: HISTORY_VERSION_LIMIT }, (_, index) => ({
    id: `version-${index}`,
    createdAt: new Date(index * 1000).toISOString(),
    sizeBytes: 1,
    fingerprint: `fingerprint-${index}`
  }));
  const plan = planHistoryRetention(versions, { sizeBytes: 1, fingerprint: "new" });
  assert.equal(plan.accepted, true);
  assert.deepEqual(plan.deleteIds, ["version-0"]);
});

test("rispetta il budget totale di 20 MB cancellando le versioni più vecchie", () => {
  const versions = Array.from({ length: 4 }, (_, index) => ({
    id: `version-${index}`,
    createdAt: new Date(index * 1000).toISOString(),
    sizeBytes: HISTORY_VERSION_BYTES,
    fingerprint: `fingerprint-${index}`
  }));
  const plan = planHistoryRetention(versions, { sizeBytes: 1, fingerprint: "new" });
  assert.equal(plan.accepted, true);
  assert.deepEqual(plan.deleteIds, ["version-0"]);
  const keptBytes = versions.slice(1).reduce((sum, version) => sum + version.sizeBytes, 0) + 1;
  assert.ok(keptBytes <= HISTORY_TOTAL_BYTES);
});

test("salta snapshot consecutivi equivalenti", () => {
  const fingerprint = historyFingerprint({ notes: [{ id: "n1", text: "nota" }] });
  const plan = planHistoryRetention([{ id: "latest", createdAt: "2026-01-01", sizeBytes: 20, fingerprint }], {
    sizeBytes: 20,
    fingerprint
  });
  assert.equal(plan.duplicate, true);
  assert.deepEqual(plan.deleteIds, []);
});
