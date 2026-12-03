// Chrome serializes this function for scripting.executeScript. Keep it self-contained.
export function fieldAction(mode, expectedPage, selector, value, expectedSignature) {
  const page = location.origin + location.pathname + location.search + location.hash;
  if (!/^https?:$/i.test(location.protocol)) return { status: 'unsupported-page' };
  if (expectedPage && page !== expectedPage) return { status: 'page-mismatch' };

  function eligible(el) {
    if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) return false;
    if (el instanceof HTMLInputElement && !['text', 'search'].includes(el.type)) return false;
    if (el.readOnly || el.disabled || el.matches(':disabled') || el.closest('[inert], [aria-disabled="true"], [aria-hidden="true"], [hidden]')) return false;
    if (!el.getClientRects().length) return false;
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0 || style.contentVisibility === 'hidden') return false;
    }
    const form = el.form ?? el.closest('form');
    if (form?.querySelector('input[type="password"], input[autocomplete~="current-password"], input[autocomplete~="new-password"]')) return false;
    const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
    if (autocomplete.some(token => /^(?:one-time-code|username|current-password|new-password|webauthn|cc-.*|transaction-.*)$/.test(token))) return false;
    if ((el.getAttribute('inputmode') || '').toLowerCase() === 'numeric') return false;
    const signals = ['name', 'id', 'aria-label', 'placeholder', 'title', 'data-testid']
      .map(name => el.getAttribute(name) || '')
      .concat(Array.from(el.labels || [], label => label.textContent || ''))
      .join(' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
    if (/(?:pass[\s_-]*(?:word|code|phrase)|passwd|\b(?:pin|otp|totp|mfa|2fa|cvv|cvc|ssn|credential|username|email|phone|secret|token|account|login)\b|(?:credit|debit)[\s_-]*card|card[\s_-]*(?:number|code|no|expiry|expiration|pin)|(?:one[\s_-]*time|verification|security|auth)[\s_-]*(?:code|token)|비밀번호|인증[\s_-]*(?:번호|코드)|카드[\s_-]*번호|주민등록번호|로그인|이메일|전화번호)/.test(signals)) return false;
    return true;
  }

  function signature(el) {
    return JSON.stringify([el.localName, el.getAttribute('name') || '', el.getAttribute('autocomplete') || '',
      el instanceof HTMLInputElement ? el.type : 'textarea']);
  }

  function findUnique(css) {
    try {
      const matches = document.querySelectorAll(css);
      return matches.length === 1 ? matches[0] : null;
    } catch {
      return null;
    }
  }

  if (mode === 'inspect') {
    const fields = [];
    // No existing input values are read. Prefer stable, unique site attributes
    // to a position-based selector that could hit the wrong field in another tab.
    for (const el of document.querySelectorAll('input,textarea')) {
      if (!eligible(el)) continue;
      const candidates = ['id', 'data-testid', 'name'].flatMap(name => {
        const attr = el.getAttribute(name);
        return attr && attr.length <= 120 ? [el.localName + '[' + name + '=' + CSS.escape(attr) + ']'] : [];
      });
      const locator = candidates.find(css => findUnique(css) === el);
      if (!locator) continue;
      const label = el.getAttribute('aria-label') || Array.from(el.labels || [], item => item.textContent?.trim()).filter(Boolean).join(' ')
        || el.getAttribute('placeholder') || locator;
      fields.push({ selector: locator, label: label.trim().slice(0, 120), signature: signature(el) });
      if (fields.length >= 80) break;
    }
    return { status: 'ready', page, fields };
  }

  if (mode !== 'fill' || typeof selector !== 'string' || selector.length > 512 || !selector
      || typeof value !== 'string' || value.length > 8192 || typeof expectedSignature !== 'string') {
    return { status: 'invalid-request' };
  }
  const el = findUnique(selector);
  if (!el) return { status: 'missing-or-ambiguous' };
  if (!eligible(el) || signature(el) !== expectedSignature || (el.maxLength >= 0 && value.length > el.maxLength)) {
    return { status: 'blocked-field' };
  }
  try {
    const input = el instanceof HTMLInputElement;
    const sample = document.createElement(input ? 'input' : 'textarea');
    if (input) sample.type = el.type;
    const nativePrototype = input ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(nativePrototype, 'value')?.set;
    if (!setter) return { status: 'unavailable' };
    setter.call(sample, value);
    if (sample.value !== value) return { status: 'blocked-field' };
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    return { status: 'filled' };
  } catch {
    return { status: 'unavailable' };
  }
}
