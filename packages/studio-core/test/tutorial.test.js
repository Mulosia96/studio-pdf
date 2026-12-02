
import test from 'node:test';
import assert from 'node:assert/strict';
import { installTutorial } from '../src/tutorial.js';

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = new Map();
    this.handlers = new Map();
    this.style = {};
    this.dataset = {};
  }
  append(...children) { this.children.push(...children); }
  addEventListener(type, handler) { this.handlers.set(type, handler); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  showModal() { this.open = true; }
}

function fakeDocument() {
  const toolbar = new FakeElement('header');
  const body = new FakeElement('body');
  const documentRef = {
    body,
    querySelector: (selector) => selector === '.top-actions' ? toolbar : null,
    createElement: (tag) => new FakeElement(tag),
    getElementById: (id) => [...toolbar.children, ...body.children].find((element) => element.id === id) || null
  };
  return { documentRef, toolbar, body };
}

test('installa una guida e apre il dialogo dal pulsante', () => {
  const { documentRef, toolbar, body } = fakeDocument();
  const tutorial = installTutorial('Studio Spazio', ['Apri gli appunti.', 'Salva il backup.'], { documentRef, buttonClass: 'icon-button', buttonLabel: '?' });

  assert.equal(tutorial.button.className, 'icon-button');
  assert.equal(tutorial.button.textContent, '?');
  assert.equal(toolbar.children[0], tutorial.button);
  assert.equal(body.children[0], tutorial.dialog);
  tutorial.button.handlers.get('click')();
  assert.equal(tutorial.dialog.open, true);
  assert.equal(tutorial.dialog.children[0].children[1].children.length, 2);
});

test('inserisce i contenuti come testo e non interpreta HTML fornito nei passaggi', () => {
  const { documentRef } = fakeDocument();
  const markup = '<img src=x onerror=alert(1)>';
  const tutorial = installTutorial(markup, [markup], { documentRef });
  const heading = tutorial.dialog.children[0].children[0].children[0].children[1];
  const step = tutorial.dialog.children[0].children[1].children[0];

  assert.equal(heading.textContent, markup);
  assert.equal(step.textContent, markup);
  assert.equal(heading.innerHTML, undefined);
  assert.equal(step.innerHTML, undefined);
});

test('non duplica il tutorial se la toolbar è già occupata', () => {
  const { documentRef, toolbar } = fakeDocument();
  toolbar.children.push(Object.assign(new FakeElement('button'), { id: 'productTutorialButton' }));
  assert.equal(installTutorial('Studio', [], { documentRef }), null);
});
