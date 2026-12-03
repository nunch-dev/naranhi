export type FieldSyncStatus =
  | 'filled'
  | 'origin-mismatch'
  | 'invalid-selector'
  | 'missing'
  | 'ambiguous'
  | 'unsupported'
  | 'blocked'
  | 'not-visible'
  | 'unavailable';

export function validateFieldSync(selector: unknown, value: unknown): {selector: string; value: string} {
  if (typeof selector !== 'string' || !selector.trim() || selector.length > 512 || selector.includes('\0')) {
    throw new Error('512자 이하의 CSS 선택자를 입력해 주세요.');
  }
  if (typeof value !== 'string' || value.length > 8192) {
    throw new Error('입력값은 8,192자 이하의 문자열이어야 해요.');
  }
  return { selector: selector.trim(), value };
}

// Serialized into the top-level page. Keep this function self-contained, and
// never interpolate selectors or values as executable source.
function fillMatchingField(expectedOrigin: string, selector: string, value: string): FieldSyncStatus {
  if (location.origin !== expectedOrigin) return 'origin-mismatch';
  let matches: NodeListOf<Element>;
  try {
    matches = document.querySelectorAll(selector);
  } catch {
    return 'invalid-selector';
  }
  if (!matches.length) return 'missing';
  if (matches.length !== 1) return 'ambiguous';
  const el = matches[0];
  if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) return 'unsupported';
  if (el instanceof HTMLInputElement && !['text', 'search', 'url', 'email', 'tel', 'number'].includes(el.type)) return 'unsupported';
  if (el.disabled || el.readOnly || el.matches(':disabled') || el.closest('[inert], [aria-disabled="true"]')) return 'blocked';
  if (!el.getClientRects().length || el.closest('[hidden], [aria-hidden="true"]')) return 'not-visible';
  for (let ancestor: Element | null = el; ancestor; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0 || style.contentVisibility === 'hidden') return 'not-visible';
  }

  const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
  if (autocomplete.some(token => /^(?:one-time-code|username|current-password|new-password|webauthn|cc-.*|transaction-.*)$/.test(token))) return 'blocked';
  const fieldName = ['name', 'id', 'aria-label', 'placeholder', 'title', 'data-testid']
    .map(attribute => el.getAttribute(attribute) || '').join(' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  if (/(?:pass[\s_-]*(?:word|code|phrase)|passwd|\b(?:pin|otp|totp|mfa|2fa|cvv|cvc|ssn|credential|username)\b|(?:credit|debit)[\s_-]*card|card[\s_-]*(?:number|code|no|expiry|expiration|pin)|(?:one[\s_-]*time|verification|security|auth)[\s_-]*(?:code|token)|비밀번호|인증[\s_-]*(?:번호|코드)|카드[\s_-]*번호|주민등록번호)/.test(fieldName)) return 'blocked';
  const loginForm = el.form ?? el.closest('form');
  if (loginForm?.querySelector('input[type="password"], input[autocomplete~="current-password"], input[autocomplete~="new-password"]')) return 'blocked';
  if (el.maxLength >= 0 && value.length > el.maxLength) return 'blocked';

  const prototype = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (!setter) return 'unavailable';
  try {
    // A detached control first verifies that browser sanitization would not
    // silently change the requested value (e.g. invalid numeric input).
    const sample = el instanceof HTMLInputElement ? document.createElement('input') : document.createElement('textarea');
    if (sample instanceof HTMLInputElement && el instanceof HTMLInputElement) {
      sample.type = el.type;
      sample.multiple = el.multiple;
    }
    setter.call(sample, value);
    if (sample.value !== value) return 'blocked';
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    return 'filled';
  } catch {
    return 'unavailable';
  }
}

export function makeFieldScript(origin: string, selector: string, value: string): string {
  const args = JSON.stringify([origin, selector, value]).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return '(' + fillMatchingField.toString() + ')(...' + args + ')';
}
