export type MirrorEvent =
  | { kind: 'input'; key: string; value: string }
  | { kind: 'click'; key: string };

const mirrorKey = /^[a-zA-Z0-9_-]{1,64}$/;
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

// For an opt-in local QA page, a hash change alone does not select a new page.
export function mirrorPageKey(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || !loopbackHosts.has(url.hostname) ||
        url.username || url.password) return;
    return url.origin + url.pathname + url.search;
  } catch { return; }
}

export function sameMirrorPage(source: string, target: string): boolean {
  const page = mirrorPageKey(source);
  return page !== undefined && page === mirrorPageKey(target);
}

export function parseMirrorEvent(value: unknown): MirrorEvent | undefined {
  if (!value || typeof value !== 'object') return;
  const message = value as { kind?: unknown; key?: unknown; value?: unknown };
  if (typeof message.key !== 'string' || !mirrorKey.test(message.key)) return;
  if (message.kind === 'click') return { kind: 'click', key: message.key };
  if (message.kind === 'input' && typeof message.value === 'string' && message.value.length <= 2048) {
    return { kind: 'input', key: message.key, value: message.value };
  }
}
