const TEXT_CONTROLS = 'textarea, input[type="text"], input[type="search"], input:not([type]), [contenteditable="true"], [contenteditable="plaintext-only"]';

function isProofreadable(element) {
  if (!element || typeof element !== 'object') return false;
  if (element.getAttribute?.('data-proofreading') === 'off') return false;
  if (element.getAttribute?.('spellcheck')?.toLowerCase() === 'false') return false;

  const tag = String(element.tagName || '').toLowerCase();
  if (tag === 'textarea') return true;
  if (tag === 'input') {
    const type = String(element.getAttribute?.('type') || element.type || 'text').toLowerCase();
    return type === 'text' || type === 'search';
  }
  return element.getAttribute?.('contenteditable') === 'true'
    || element.getAttribute?.('contenteditable') === 'plaintext-only';
}

function enableElement(element, language) {
  if (!isProofreadable(element)) return false;
  element.spellcheck = true;
  if (!element.hasAttribute?.('lang') && !element.getAttribute?.('lang')) element.setAttribute?.('lang', language);
  element.dataset && (element.dataset.studioProofreading = 'enabled');
  return true;
}

/** Enables the host browser/OS spelling UI on writing fields, including fields added later. */
export function installProofreading(root = globalThis.document, { language = 'it-IT', observe = true } = {}) {
  if (!root?.querySelectorAll) return () => {};

  const scan = (node) => {
    let enabled = 0;
    if (node?.nodeType === 1 && enableElement(node, language)) enabled += 1;
    for (const element of node?.querySelectorAll?.(TEXT_CONTROLS) || []) {
      if (enableElement(element, language)) enabled += 1;
    }
    return enabled;
  };

  scan(root);
  if (!observe) return () => {};
  const Observer = root.defaultView?.MutationObserver || globalThis.MutationObserver;
  if (typeof Observer !== 'function') return () => {};

  const observer = new Observer((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes || []) scan(node);
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
