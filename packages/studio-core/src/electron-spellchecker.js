export function configureItalianSpellchecker(session, platform = globalThis.process?.platform) {
  if (typeof session?.setSpellCheckerEnabled !== 'function') return { enabled: false, languages: [] };
  try { session.setSpellCheckerEnabled(true); }
  catch { return { enabled: false, languages: [] }; }

  if (platform === 'darwin') return { enabled: true, languages: [] };
  const available = Array.isArray(session.availableSpellCheckerLanguages) ? session.availableSpellCheckerLanguages : [];
  const languages = available.filter((language) => /^it(?:-|$)/i.test(String(language)));
  if (languages.length && typeof session.setSpellCheckerLanguages === 'function') {
    try { session.setSpellCheckerLanguages(languages); }
    catch { return { enabled: true, languages: [] }; }
  }
  return { enabled: true, languages };
}

export function attachItalianSpellcheckerMenu(webContents, { Menu, MenuItem, session = webContents?.session, window } = {}) {
  if (!webContents?.on || typeof Menu !== 'function' || typeof MenuItem !== 'function') return () => {};

  const onContextMenu = (event, params = {}) => {
    const suggestions = [...new Set((params.dictionarySuggestions || []).map((word) => String(word)).filter(Boolean))].slice(0, 8);
    const misspelledWord = String(params.misspelledWord || '').trim();
    if (!suggestions.length && !misspelledWord) return;

    const menu = new Menu();
    for (const suggestion of suggestions) {
      menu.append(new MenuItem({ label: suggestion, click: () => webContents.replaceMisspelling?.(suggestion) }));
    }
    if (suggestions.length && misspelledWord) menu.append(new MenuItem({ type: 'separator' }));
    if (misspelledWord && typeof session?.addWordToSpellCheckerDictionary === 'function') {
      menu.append(new MenuItem({
        label: 'Aggiungi al dizionario',
        click: () => session.addWordToSpellCheckerDictionary(misspelledWord)
      }));
    }
    event.preventDefault?.();
    menu.popup(window ? { window } : undefined);
  };

  webContents.on('context-menu', onContextMenu);
  return () => webContents.removeListener?.('context-menu', onContextMenu);
}

