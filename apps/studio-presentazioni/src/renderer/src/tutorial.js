export function installTutorial(product, steps) {
  const header = document.querySelector('.top-actions') || document.querySelector('.toolbar') || document.querySelector('header');
  if (!header || document.getElementById('productTutorialButton')) return;
  const button = document.createElement('button');
  button.id = 'productTutorialButton';
  button.type = 'button';
  button.className = 'button quiet';
  button.textContent = 'Guida';
  button.title = `Apri il tutorial di ${product}`;
  const dialog = document.createElement('dialog');
  dialog.id = 'productTutorialDialog';
  dialog.style.cssText = 'width:min(540px,calc(100vw - 32px));border:1px solid #dce3ec;border-radius:16px;padding:0;color:#172235;box-shadow:0 22px 70px #12223b35;font:14px/1.5 system-ui,sans-serif';
  dialog.innerHTML = `<form method="dialog" style="padding:24px"><div style="display:flex;justify-content:space-between;align-items:start;gap:12px"><div><div style="font-size:10px;letter-spacing:.14em;color:#65758a;font-weight:700">TUTORIAL RAPIDO</div><h2 style="margin:5px 0 12px;font-size:23px">${product}</h2></div><button value="close" aria-label="Chiudi" style="border:0;background:#eef2f7;border-radius:8px;width:32px;height:32px;font-size:20px">×</button></div><ol style="padding-left:21px;margin:8px 0 18px">${steps.map((step) => `<li style="padding:5px 0">${step}</li>`).join('')}</ol><button class="button primary" value="close" style="border:0;border-radius:9px;padding:9px 16px;background:#315eae;color:white;font-weight:700">Ho capito</button></form>`;
  header.append(button);
  document.body.append(dialog);
  button.addEventListener('click', () => dialog.showModal());
  for (const field of document.querySelectorAll('textarea,[contenteditable="true"],input[type="text"],input[type="search"]')) {
    if (field.id !== 'formulaInput' && field.id !== 'cellAddress') field.spellcheck = true;
  }
}
