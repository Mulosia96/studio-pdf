function makeElement(documentRef, tag, { className = '', text = '', styles = {} } = {}) {
  const element = documentRef.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  for (const [property, value] of Object.entries(styles)) element.style[property] = value;
  return element;
}

/** Adds a short, accessible, text-only tutorial to an app's existing toolbar. */
export function installTutorial(product, steps, {
  documentRef = globalThis.document,
  buttonLabel = 'Guida',
  buttonClass = 'button quiet'
} = {}) {
  if (!product || !Array.isArray(steps)) return null;
  if (!documentRef?.querySelector || !documentRef?.createElement || !documentRef?.body) return null;

  const header = documentRef.querySelector('.top-actions')
    || documentRef.querySelector('.toolbar')
    || documentRef.querySelector('header');
  if (!header || documentRef.getElementById?.('productTutorialButton')) return null;

  const button = makeElement(documentRef, 'button', { className: buttonClass, text: buttonLabel });
  button.id = 'productTutorialButton';
  button.type = 'button';
  button.title = `Apri il tutorial di ${product}`;
  button.setAttribute('aria-label', button.title);

  const dialog = makeElement(documentRef, 'dialog');
  dialog.id = 'productTutorialDialog';
  dialog.setAttribute('aria-labelledby', 'productTutorialTitle');
  dialog.style.cssText = 'width:min(540px,calc(100vw - 32px));border:1px solid #dce3ec;border-radius:16px;padding:0;color:#172235;box-shadow:0 22px 70px #12223b35;font:14px/1.5 system-ui,sans-serif';

  const form = makeElement(documentRef, 'form', { styles: { padding: '24px' } });
  form.method = 'dialog';
  const headingRow = makeElement(documentRef, 'div', { styles: { display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '12px' } });
  const headingGroup = makeElement(documentRef, 'div');
  const kicker = makeElement(documentRef, 'div', { text: 'TUTORIAL RAPIDO', styles: { fontSize: '10px', letterSpacing: '.14em', color: '#65758a', fontWeight: '700' } });
  const heading = makeElement(documentRef, 'h2', { text: product, styles: { margin: '5px 0 12px', fontSize: '23px' } });
  heading.id = 'productTutorialTitle';
  headingGroup.append(kicker, heading);

  const closeButton = makeElement(documentRef, 'button', { text: '×', styles: { border: '0', background: '#eef2f7', borderRadius: '8px', width: '32px', height: '32px', fontSize: '20px' } });
  closeButton.value = 'close';
  closeButton.setAttribute('aria-label', 'Chiudi');
  headingRow.append(headingGroup, closeButton);

  const list = makeElement(documentRef, 'ol', { styles: { paddingLeft: '21px', margin: '8px 0 18px' } });
  for (const step of steps) {
    list.append(makeElement(documentRef, 'li', { text: String(step), styles: { padding: '5px 0' } }));
  }
  const doneButton = makeElement(documentRef, 'button', { className: 'button primary', text: 'Ho capito', styles: { border: '0', borderRadius: '9px', padding: '9px 16px', background: '#315eae', color: 'white', fontWeight: '700' } });
  doneButton.value = 'close';
  form.append(headingRow, list, doneButton);
  dialog.append(form);
  header.append(button);
  documentRef.body.append(dialog);
  button.addEventListener('click', () => dialog.showModal());

  return { button, dialog };
}
