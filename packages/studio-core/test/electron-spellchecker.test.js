import test from 'node:test';
import assert from 'node:assert/strict';
import { attachItalianSpellcheckerMenu, configureItalianSpellchecker } from '../src/electron-spellchecker.js';

test('abilita il correttore e sceglie i dizionari italiani disponibili su Windows', () => {
  const calls = [];
  const session = {
    availableSpellCheckerLanguages: ['en-US', 'it', 'it-IT', 'fr'],
    setSpellCheckerEnabled: (enabled) => calls.push(['enabled', enabled]),
    setSpellCheckerLanguages: (languages) => calls.push(['languages', languages])
  };

  assert.deepEqual(configureItalianSpellchecker(session, 'win32'), { enabled: true, languages: ['it', 'it-IT'] });
  assert.deepEqual(calls, [['enabled', true], ['languages', ['it', 'it-IT']]]);
});

test('lascia a macOS il rilevamento della lingua del correttore di sistema', () => {
  const calls = [];
  const session = {
    availableSpellCheckerLanguages: ['it-IT'],
    setSpellCheckerEnabled: (enabled) => calls.push(['enabled', enabled]),
    setSpellCheckerLanguages: (languages) => calls.push(['languages', languages])
  };

  assert.deepEqual(configureItalianSpellchecker(session, 'darwin'), { enabled: true, languages: [] });
  assert.deepEqual(calls, [['enabled', true]]);
});

test('mostra suggerimenti e aggiunta al dizionario nel menu contestuale', () => {
  let handler;
  let shownMenu;
  let replacedWord = '';
  let addedWord = '';
  let prevented = false;
  class FakeMenuItem { constructor(options) { Object.assign(this, options); } }
  class FakeMenu {
    items = [];
    append(item) { this.items.push(item); }
    popup(options) { shownMenu = { items: this.items, options }; }
  }
  const window = {};
  const webContents = {
    session: { addWordToSpellCheckerDictionary: (word) => { addedWord = word; } },
    on: (_name, callback) => { handler = callback; },
    replaceMisspelling: (word) => { replacedWord = word; }
  };

  const dispose = attachItalianSpellcheckerMenu(webContents, { Menu: FakeMenu, MenuItem: FakeMenuItem, window });
  handler({ preventDefault: () => { prevented = true; } }, { dictionarySuggestions: ['corretto', 'esatto'], misspelledWord: 'correto' });

  assert.deepEqual(shownMenu.items.map((item) => item.label || item.type), ['corretto', 'esatto', 'separator', 'Aggiungi al dizionario']);
  assert.equal(shownMenu.options.window, window);
  assert.equal(prevented, true);
  shownMenu.items[0].click();
  shownMenu.items[3].click();
  assert.equal(replacedWord, 'corretto');
  assert.equal(addedWord, 'correto');
  dispose();
});

test('non sostituisce il normale menu contestuale quando non ci sono errori', () => {
  let handler;
  let menuOpened = false;
  class FakeMenuItem { constructor(options) { Object.assign(this, options); } }
  class FakeMenu { append() {} popup() { menuOpened = true; } }
  attachItalianSpellcheckerMenu({ on: (_name, callback) => { handler = callback; } }, { Menu: FakeMenu, MenuItem: FakeMenuItem });
  handler({ preventDefault() { throw new Error('Il menu normale non deve essere intercettato.'); } }, { dictionarySuggestions: [], misspelledWord: '' });
  assert.equal(menuOpened, false);
});

