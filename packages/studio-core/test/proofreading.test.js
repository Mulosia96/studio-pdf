
import test from 'node:test';
import assert from 'node:assert/strict';
import { installProofreading } from '../src/proofreading.js';

function control({ tagName = 'TEXTAREA', type = '', attributes = {} } = {}) {
  const values = new Map(Object.entries(attributes));
  return {
    tagName,
    nodeType: 1,
    type,
    dataset: {},
    spellcheck: false,
    getAttribute(name) { return values.get(name) ?? null; },
    hasAttribute(name) { return values.has(name); },
    setAttribute(name, value) { values.set(name, String(value)); }
  };
}

function rootWith(elements) {
  return { querySelectorAll: () => elements };
}

test('abilita il correttore italiano sui campi testuali', () => {
  const textarea = control();
  const text = control({ tagName: 'INPUT', type: 'text' });
  const search = control({ tagName: 'INPUT', type: 'search' });

  installProofreading(rootWith([textarea, text, search]), { observe: false });

  for (const field of [textarea, text, search]) {
    assert.equal(field.spellcheck, true);
    assert.equal(field.getAttribute('lang'), 'it-IT');
    assert.equal(field.dataset.studioProofreading, 'enabled');
  }
});

test('rispetta le esclusioni e non abilita campi non testuali', () => {
  const formula = control({ tagName: 'INPUT', type: 'text', attributes: { 'data-proofreading': 'off' } });
  const disabled = control({ tagName: 'TEXTAREA', attributes: { spellcheck: 'false' } });
  const amount = control({ tagName: 'INPUT', type: 'number' });

  installProofreading(rootWith([formula, disabled, amount]), { observe: false });

  assert.equal(formula.spellcheck, false);
  assert.equal(disabled.spellcheck, false);
  assert.equal(amount.spellcheck, false);
});

test('mantiene la lingua scelta e controlla i campi aggiunti dinamicamente', () => {
  let callback;
  let disconnected = false;
  class FakeObserver {
    constructor(handler) { callback = handler; }
    observe() {}
    disconnect() { disconnected = true; }
  }
  const existing = control({ tagName: 'INPUT', type: 'text', attributes: { lang: 'en-GB' } });
  const root = { querySelectorAll: () => [existing], defaultView: { MutationObserver: FakeObserver } };
  const stop = installProofreading(root);
  const added = control({ tagName: 'DIV', attributes: { contenteditable: 'true' } });
  callback([{ addedNodes: [added] }]);

  assert.equal(existing.getAttribute('lang'), 'en-GB');
  assert.equal(added.spellcheck, true);
  assert.equal(added.getAttribute('lang'), 'it-IT');
  stop();
  assert.equal(disconnected, true);
});
