// A sandboxed preload cannot import arbitrary project files at runtime.
// Keep this shape and URL check aligned with the main-process mirror.ts.
const { ipcRenderer } = require('electron') as typeof import('electron');
const keyPattern = /^[a-zA-Z0-9_-]{1,64}$/;
const marker = 'data-pane-sync';
const sensitive = /(?:pass(?:word|code|phrase)|credential|user[^a-z0-9]*name|(?:access|refresh|auth|api)[^a-z0-9]*(?:token|key)|secret|one[^a-z0-9]*time[^a-z0-9]*(?:code|password)|(?:^|[^a-z0-9])(?:otp|totp|pin|cv[cv]|csc|cc)(?:$|[^a-z0-9])|(?:credit|debit)[^a-z0-9]*card|card[^a-z0-9]*(?:number|no|cvc|expiry|expiration)|security[^a-z0-9]*code|account[^a-z0-9]*number|주민등록|비밀번호|인증번호|카드번호)/i;
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
let enabled = false;

function pageKey(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || !loopback.has(url.hostname) ||
        url.username || url.password) return;
    return url.origin + url.pathname + url.search;
  } catch { return; }
}

function currentPage(): string | undefined {
  return window === window.top ? pageKey(window.location.href) : undefined;
}

function pick(key: unknown): Element | undefined {
  if (typeof key !== 'string' || !keyPattern.test(key)) return;
  const matches = document.querySelectorAll('[' + marker + '="' + key + '"]');
  return matches.length === 1 ? matches[0] : undefined;
}

function isUsable(element: Element): boolean {
  if (element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true' ||
      element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  const computed = window.getComputedStyle(element);
  return computed.display !== 'none' && computed.visibility === 'visible' &&
    computed.opacity !== '0' && element.getClientRects().length > 0;
}

function isField(element: Element): element is HTMLInputElement | HTMLTextAreaElement {
  const field = element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && ['text', 'search'].includes(element.type));
  if (!field || element.readOnly || !isUsable(element)) return false;
  const attributes = [marker, 'id', 'name', 'autocomplete', 'placeholder', 'aria-label', 'inputmode'];
  const hint = attributes.map(name => element.getAttribute(name) ?? '').join(' ');
  // A field must be intentionally tagged. Also refuse suspicious field names
  // and common numeric/opaque fields used for credentials and verification.
  const masked = window.getComputedStyle(element).getPropertyValue('-webkit-text-security');
  return (!masked || masked === 'none') && !sensitive.test(hint) && !['numeric', 'decimal'].includes(element.inputMode) &&
    !sensitive.test(Array.from(element.labels ?? [], label => label.textContent ?? '').join(' '));
}

function isButton(element: Element): element is HTMLButtonElement {
  return element instanceof HTMLButtonElement &&
    element.getAttribute('type')?.toLowerCase() === 'button' && isUsable(element);
}

ipcRenderer.on('mirror:config', (_event, next: unknown) => { enabled = next === true; });

document.addEventListener('input', event => {
  const target = event.target;
  if (!enabled || !event.isTrusted || !currentPage() || !(target instanceof Element)) return;
  const key = target.getAttribute(marker);
  if (pick(key) !== target || !isField(target)) return;
  const value = target.value;
  if (value.length <= 2048) ipcRenderer.send('mirror:event', { kind: 'input', key, value });
}, true);

document.addEventListener('click', event => {
  if (!enabled || !event.isTrusted || !currentPage() || !(event.target instanceof Element)) return;
  const button = event.target.closest('button[' + marker + ']');
  if (!button || !isButton(button)) return;
  const key = button.getAttribute(marker);
  if (pick(key) === button) ipcRenderer.send('mirror:event', { kind: 'click', key });
}, true);

ipcRenderer.on('mirror:apply', (_event, message: unknown, sourceURL: unknown) => {
  if (!enabled || typeof sourceURL !== 'string' || !message || typeof message !== 'object') return;
  const page = currentPage();
  if (!page || page !== pageKey(sourceURL)) return;
  const { kind, key, value } = message as { kind?: unknown; key?: unknown; value?: unknown };
  const element = pick(key);
  if (!element) return;
  if (kind === 'click' && isButton(element)) {
    element.click();
  } else if (kind === 'input' && isField(element) && typeof value === 'string' &&
             value.length <= 2048 && (element.maxLength < 0 || value.length <= element.maxLength) &&
             element.value !== value) {
    // Use the native setter so controlled inputs see the same bubbling input
    // event as the app receives for a user's ordinary text edit.
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setValue = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (!setValue) return;
    setValue.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  }
});
