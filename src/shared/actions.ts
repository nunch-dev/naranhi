export type ActionTarget = {
  tag: string;
  kind: 'id' | 'data-testid' | 'data-test' | 'name' | 'aria-label' | 'placeholder' | 'href' | 'text' | 'label';
  key: string;
  variant: string;
};
export type PaneAction =
  { kind: 'click' | 'enter'; target: ActionTarget; alternatives?: ActionTarget[]; credentialSubmit?: true } |
  { kind: 'input'; target: ActionTarget; value: string | string[] };

export function paneActionSyncKind(action: PaneAction): Extract<SyncKind, 'click' | 'input'> {
  return action.kind === 'enter' ? 'click' : action.kind;
}

export function actionPage(raw: string): URL | undefined {
  try {
    const url = new URL(raw);
    if (url.username || url.password) return;
    if (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return url;
  } catch { /* not a web page */ }
}

export function sameActionPage(a: string, b: string): boolean {
  const left = actionPage(a), right = actionPage(b);
  return Boolean(left && right && left.href === right.href);
}

export function parsePaneAction(raw: unknown): PaneAction | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { kind, target, value, alternatives, credentialSubmit } = raw as { kind?: unknown; target?: unknown; value?: unknown; alternatives?: unknown; credentialSubmit?: unknown };
  if (kind !== 'input' && kind !== 'click' && kind !== 'enter') return;
  const parsed = parseTarget(target);
  if (!parsed) return;
  if (kind === 'click' || kind === 'enter') {
    const fallback = kind === 'click' && Array.isArray(alternatives) && alternatives.length <= 3
      ? alternatives.map(parseTarget).filter((key): key is ActionTarget =>
        Boolean(key && key.tag === parsed.tag && key.variant === parsed.variant)) : [];
    return { kind, target: parsed,
      ...(fallback.length ? { alternatives: fallback } : {}),
      ...(credentialSubmit === true ? { credentialSubmit: true } : {}) };
  }
  const safe = (v: unknown): v is string => typeof v === 'string' && v.length <= 8192 && !v.includes('\0');
  if (safe(value)) return { kind, target: parsed, value };
  if (Array.isArray(value) && value.length <= 128 && value.every(v => safe(v) && v.length <= 400)) {
    return { kind, target: parsed, value: [...value] };
  }
}

// A credential form issues or replaces a session for its browser profile.
// Acting on two frames in the same partition would submit the same login twice.
export function actionRecipients<T extends { partition: string }>(
  action: PaneAction, sourcePartition: string, peers: T[],
): { recipients: T[]; skipped: T[] } {
  if (action.kind === 'input' || !action.credentialSubmit) return { recipients: peers, skipped: [] };
  const usedPartitions = new Set([sourcePartition]);
  const recipients: T[] = [], skipped: T[] = [];
  for (const peer of peers) {
    if (usedPartitions.has(peer.partition)) skipped.push(peer);
    else { usedPartitions.add(peer.partition); recipients.push(peer); }
  }
  return { recipients, skipped };
}

function parseTarget(target: unknown): ActionTarget | undefined {
  if (!target || typeof target !== 'object') return;
  const { tag, kind: keyKind, key, variant } = target as Partial<ActionTarget>;
  if (typeof tag !== 'string' || !/^[a-z][a-z0-9-]{0,48}$/.test(tag) ||
      !keyKind || !['id', 'data-testid', 'data-test', 'name', 'aria-label', 'placeholder', 'href', 'text', 'label'].includes(keyKind) ||
      typeof key !== 'string' || !key || key.length > 400 || /[\x00-\x1f\x7f]/.test(key) ||
      typeof variant !== 'string' || variant.length > 256 || variant.includes('\0')) return;
  return { tag, kind: keyKind, key, variant };
}

// The replay fallback copies a settled GET destination, not request bodies,
// credentials embedded in a URL, or an OAuth/SSO callback to another profile.
export function followableActionURL(raw: string, origin: string): string | undefined {
  if (raw.length > 4096) return;
  const page = actionPage(raw);
  if (!page || page.origin !== origin) return;
  const privateKey = /^(?:code|state|samlresponse|relaystate|ticket|assertion|(?:.*[_-])?token|password|passwd|secret|credential|otp|api[_-]?key)$/i;
  if ([...page.searchParams.keys()].some(key => privateKey.test(key))) return;
  try {
    const hash = decodeURIComponent(page.hash);
    if (hash.split(/[?#&]/).some(part => part.includes('=') && privateKey.test(part.split('=')[0]))) return;
    if (/(?:^|\/)(?:oauth2?|saml|sso)(?:\/|$)|\/(?:callback|password-reset|reset-password)(?:\/|$)/i.test(page.pathname)) return;
  } catch { return; }
  return page.href;
}

export type NavigationComparison = 'same' | 'moving' | 'different' | 'outside';

export function compareNavigation(input: {
  origin: string; current: string; reference: string; loading: boolean;
}): NavigationComparison {
  if (input.loading) return 'moving';
  if (actionPage(input.current)?.origin !== input.origin || actionPage(input.reference)?.origin !== input.origin) return 'outside';
  return sameActionPage(input.current, input.reference) ? 'same' : 'different';
}

// Followers never navigate a document on their own, so a new document in the
// leader is reopened even on the same address (a server can answer a form
// there). An in-page route change is reopened only when the follower's own
// replay did not already reach it.
export function followTarget(input: {
  origin: string; current: string; reference: string; newDocument: boolean;
}): string | undefined {
  if (!input.newDocument && sameActionPage(input.current, input.reference)) return;
  return followableActionURL(input.reference, input.origin);
}

export const replayWindowMs = 3000;
const readOnlyMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export function recentlyReplayed(replayedAt: number | undefined, now: number): boolean {
  return replayedAt !== undefined && now - replayedAt <= replayWindowMs;
}

export function mutationKey(method: string, url: string): string | undefined {
  const upper = method.toUpperCase();
  if (!readOnlyMethods.has(upper)) return upper + ' ' + url;
}

// A follower that shares the leader's profile repeats the leader's change only
// as a side effect of a replayed action; its own requests are left alone.
export function repeatsLeaderMutation(input: { leaderSentAt?: number; replayedAt?: number; now: number }): boolean {
  return recentlyReplayed(input.leaderSentAt, input.now) && recentlyReplayed(input.replayedAt, input.now);
}

// Layouts differ in length, so scroll positions travel as fractions of the
// scrollable range. `target` names an element scroller, or the page if absent;
// `primary` is each layout's own largest scroll area, for unnamed app shells.
export type ScrollTarget = { tag: string; kind: 'id' | 'data-testid' | 'aria-label' | 'primary'; key: string };
export type PaneScroll = { x: number; y: number; target?: ScrollTarget };

export function parsePaneScroll(raw: unknown): PaneScroll | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { x, y, target } = raw as { x?: unknown; y?: unknown; target?: unknown };
  const fraction = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  if (!fraction(x) || !fraction(y)) return;
  if (target === undefined) return { x, y };
  if (!target || typeof target !== 'object') return;
  const { tag, kind, key } = target as Partial<ScrollTarget>;
  if (typeof tag !== 'string' || !/^[a-z][a-z0-9-]{0,48}$/.test(tag) ||
      (kind !== 'id' && kind !== 'data-testid' && kind !== 'aria-label' && kind !== 'primary') ||
      typeof key !== 'string' || key.length > 400 || /[\x00-\x1f\x7f]/.test(key)) return;
  return { x, y, target: { tag, kind, key } };
}
import type { SyncKind } from './settings.ts';

