import assert from 'node:assert/strict';
import test from 'node:test';
import { createTimelineModel, formatTime } from '../src/renderer/src/timeline-model.js';

const clip = (id, inPoint, outPoint) => ({ id, type: 'clip', inPoint, outPoint });

test('somma le clip video in sequenza e prolunga il progetto con l’audio più lungo', () => {
  const timeline = createTimelineModel(() => [
    clip('intro', 2, 5),
    { id: 'music', type: 'audio', startTime: 1, duration: 9 },
    clip('outro', 0, 4),
    { id: 'voice', type: 'audio', startTime: 2, duration: 1 }
  ]);

  assert.equal(timeline.totalDuration(), 10);
  assert.equal(timeline.timelineStart('outro'), 3);
  assert.equal(timeline.timelineStart('music'), 3);
});

test('trova la clip e il tempo locale sui confini tra le clip', () => {
  const first = clip('first', 4, 8);
  const second = clip('second', 10, 13);
  const timeline = createTimelineModel(() => [first, { id: 'title', type: 'title' }, second]);

  assert.deepEqual(timeline.visibleClipAt(0), { item: first, cursor: 0, localTime: 4 });
  assert.deepEqual(timeline.visibleClipAt(3.5), { item: first, cursor: 0, localTime: 7.5 });
  assert.deepEqual(timeline.visibleClipAt(4), { item: second, cursor: 4, localTime: 10 });
  assert.deepEqual(timeline.visibleClipAt(7), { item: second, cursor: 4, localTime: 13 });
  assert.equal(timeline.visibleClipAt(7.01), null);
  assert.equal(timeline.visibleClipAt(-0.1), null);
});

test('legge gli elementi correnti anche quando il progetto viene aggiornato', () => {
  const items = [clip('first', 0, 2)];
  const timeline = createTimelineModel(() => items);
  assert.equal(timeline.totalDuration(), 2);
  items.push({ id: 'audio', type: 'audio', startTime: 0, duration: 5 });
  assert.equal(timeline.totalDuration(), 5);
});

test('formatta secondi, frame e valori non validi senza stringhe NaN', () => {
  assert.equal(formatTime(0), '00:00:00');
  assert.equal(formatTime(1.04), '00:00:01:01');
  assert.equal(formatTime(3661), '01:01:01');
  assert.equal(formatTime(-3), '00:00:00');
  assert.equal(formatTime(Number.NaN), '00:00:00');
});

test('richiede un lettore degli elementi valido', () => {
  assert.throws(() => createTimelineModel([]), /funzione/);
});
