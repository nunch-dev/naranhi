// Sandboxed page preload: no API is exposed to the page. Only the main
// process can configure selection, and the page never receives another URL.
const { ipcRenderer } = require('electron') as typeof import('electron');
type Field = { kind: 'id' | 'name' | 'label' | 'placeholder'; key: string; tag: 'input' | 'textarea' };
type Editable = HTMLInputElement | HTMLTextAreaElement;
type Config = { url: string; phase: 'picking' | 'active'; field?: Field };
let config: Config | undefined;
let lastMatch: boolean | undefined;
let matchScheduled = false;

function reportMatch() {
  const active = config, page = currentPage();
  if (active?.phase !== 'active' || !active.field) return;
  const matched = Boolean(page && page === pageKey(active.url) && matchField(active.field));
  if (matched !== lastMatch) {
    lastMatch = matched;
    ipcRenderer.send('picker:match', matched);
  }
}

function queueReport() {
  if (matchScheduled || config?.phase !== 'active') return;
  matchScheduled = true;
  requestAnimationFrame(() => { matchScheduled = false; reportMatch(); });
}

const matchObserver = new MutationObserver(queueReport);
window.addEventListener('popstate', queueReport);
const kinds = ['id', 'name', 'label', 'placeholder'] as const;
const sensitive = /(?:pass(?:word|wd|code|phrase)|credential|user[^a-z0-9]*name|(?:access|refresh|auth|api)[^a-z0-9]*(?:token|key)|secret|one[^a-z0-9]*time[^a-z0-9]*(?:code|password)|(?:^|[^a-z0-9])(?:otp|totp|pin|cv[cv]|csc|cc)(?:$|[^a-z0-9])|(?:credit|debit)[^a-z0-9]*card|card[^a-z0-9]*(?:number|no|cvc|expiry|expiration)|security[^a-z0-9]*code|account[^a-z0-9]*number|주민등록|비밀번호|인증번호|카드번호)/i;
const sensitiveContext = /(?:^|[^a-z0-9])(?:log[^a-z0-9]*in|sign[^a-z0-9]*in|sign[^a-z0-9]*on|sign[^a-z0-9]*up|sso|oauth|credentials?|checkout|payment|two[^a-z0-9]*factor|verification)(?:$|[^a-z0-9])|로그인|본인인증|결제/i;

function parseField(value: unknown): Field | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, key, tag } = value as Partial<Field>;
  if (!kind || !kinds.includes(kind) || (tag !== 'input' && tag !== 'textarea') ||
      typeof key !== 'string' || !key.trim() || key.length > 200 || /[\u0000-\u001F\u007F]/.test(key)) return;
  return { kind, key, tag };
}

function pageKey(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return;
    // Hash routers can expose different forms at the same pathname.
    return url.href;
  } catch { return; }
}

function currentPage(): string | undefined {
  return window === window.top ? pageKey(window.location.href) : undefined;
}

function isSafeValue(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2048 && !value.includes('\u0000');
}

function attr(element: Element, name: string): string {
  return element.getAttribute(name) ?? '';
}

function textHint(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function labelOf(field: Editable): string {
  const direct = textHint(attr(field, 'aria-label'));
  if (direct) return direct;
  const references = textHint(attr(field, 'aria-labelledby'));
  if (references) {
    const resolved = textHint(references.split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' '));
    if (resolved) return resolved;
  }
  return textHint(Array.from(field.labels ?? [], label => label.textContent ?? '').join(' '));
}

function isPlain(field: Element): field is Editable {
  return field instanceof HTMLTextAreaElement ||
    (field instanceof HTMLInputElement && ['text', 'search'].includes(field.type) && !field.hasAttribute('is'));
}

function isSensitive(field: Element): boolean {
  if (field instanceof HTMLInputElement && field.type === 'password') return true;
  const own = ['id', 'name', 'autocomplete', 'placeholder', 'aria-label', 'data-pane-sync'].map(name => attr(field, name)).join(' ');
  return sensitive.test(own);
}

function isSafe(field: Element): field is Editable {
  if (!isPlain(field) || field.readOnly || field.matches(':disabled') ||
      field.getAttribute('aria-disabled') === 'true' || field.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  if (/^(?:numeric|decimal)$/.test(field.inputMode) || isSensitive(field) || sensitive.test(labelOf(field))) return false;
  let path: string;
  try { path = decodeURIComponent(new URL(window.location.href).pathname); } catch { return false; }
  if (sensitiveContext.test(path)) return false;
  const form = field.form ?? field.closest('[role="form"]');
  if (form) {
    const hint = ['action', 'id', 'name', 'aria-label', 'autocomplete'].map(name => attr(form, name)).join(' ');
    if (sensitiveContext.test(hint) || Array.from(form.querySelectorAll('input,textarea')).some(other => other !== field && isSensitive(other))) return false;
  }
  const computed = window.getComputedStyle(field);
  const mask = computed.getPropertyValue('-webkit-text-security');
  return computed.display !== 'none' && computed.visibility === 'visible' &&
    computed.opacity !== '0' && (!mask || mask === 'none') && field.getClientRects().length > 0;
}

function keyFor(field: Editable, kind: Field['kind']): string {
  if (kind === 'label') return labelOf(field);
  const value = attr(field, kind);
  return kind === 'placeholder' ? textHint(value) : value;
}

function matchField(descriptor: Field): Editable | undefined {
  const fields = document.querySelectorAll(descriptor.tag);
  let one: Editable | undefined;
  for (const field of Array.from(fields)) {
    // Duplicates are ambiguous even if one of the matching controls is hidden.
    if (!isPlain(field) || keyFor(field, descriptor.kind) !== descriptor.key) continue;
    if (one) return;
    one = field;
  }
  return one && isSafe(one) ? one : undefined;
}

function describe(field: Editable): Field | undefined {
  const tag = field instanceof HTMLInputElement ? 'input' : 'textarea';
  for (const kind of kinds) {
    const candidate = parseField({ kind, key: keyFor(field, kind), tag });
    if (candidate && matchField(candidate) === field) return candidate;
  }
}

ipcRenderer.on('picker:config', (_event, value: unknown) => {
  config = undefined;
  matchObserver.disconnect();
  if (!value || typeof value !== 'object') { lastMatch = undefined; return; }
  const { url, phase, field } = value as Partial<Config>;
  if (typeof url !== 'string' || !pageKey(url) || (phase !== 'picking' && phase !== 'active')) return;
  const descriptor = parseField(field);
  if (phase === 'active' && !descriptor) return;
  config = { url, phase, field: descriptor };
  if (phase === 'active') {
    // Reconfiguration may be for a new pick even when this page previously
    // had the same status. Send the current result for every active config.
    lastMatch = undefined;
    reportMatch();
    matchObserver.observe(document, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['id', 'name', 'type', 'autocomplete', 'placeholder', 'aria-label', 'aria-labelledby', 'aria-hidden', 'aria-disabled', 'class', 'style', 'hidden', 'inert', 'disabled', 'readonly']
    });
  }
});

document.addEventListener('click', event => {
  const active = config, page = currentPage(), target = event.target;
  if (active?.phase !== 'picking' || !page || page !== pageKey(active.url) ||
      !event.isTrusted || !(target instanceof Element) || !isSafe(target)) return;
  const descriptor = describe(target);
  if (descriptor) {
    // Only a successful field pick is intercepted; normal links and
    // unrelated controls retain their behavior.
    event.preventDefault();
    event.stopImmediatePropagation();
    target.focus({ preventScroll: true });
    config = undefined;
    ipcRenderer.send('picker:picked', descriptor);
  }
}, true);

function shareFieldValue(event: Event) {
  if (event.type === 'input' && (event as InputEvent).isComposing) return;
  const active = config, page = currentPage(), target = event.target;
  if (active?.phase !== 'active' || !active.field || !page || page !== pageKey(active.url) ||
      !event.isTrusted || !(target instanceof Element)) return;
  const field = matchField(active.field);
  if (field !== target) return;
  const value = field.value;
  if (isSafeValue(value)) ipcRenderer.send('picker:input', { value });
}
document.addEventListener('input', shareFieldValue, true);
document.addEventListener('compositionend', shareFieldValue, true);

ipcRenderer.on('picker:apply', (_event, payload: unknown) => {
  const active = config;
  if (active?.phase !== 'active' || !active.field || !payload || typeof payload !== 'object') return;
  const { url, field, value } = payload as { url?: unknown; field?: unknown; value?: unknown };
  const page = currentPage(), descriptor = parseField(field);
  if (!page || typeof url !== 'string' || page !== pageKey(url) || page !== pageKey(active.url) || !descriptor ||
      descriptor.key !== active.field.key || descriptor.kind !== active.field.kind || descriptor.tag !== active.field.tag ||
      !isSafeValue(value)) return;
  const selected = matchField(descriptor);
  if (!selected || selected.value === value || (selected.maxLength >= 0 && value.length > selected.maxLength)) return;
  const prototype = selected instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (!setValue) return;
  setValue.call(selected, value);
  selected.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
});
