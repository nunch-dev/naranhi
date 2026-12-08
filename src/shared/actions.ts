export type ActionTarget = {
  tag: string;
  kind:
    | 'id'
    | 'data-testid'
    | 'data-test'
    | 'name'
    | 'aria-label'
    | 'placeholder'
    | 'href'
    | 'text'
    | 'label';
  key: string;
  variant: string;
};
export type PaneAction =
  | {
      kind: 'click' | 'enter';
      target: ActionTarget;
      alternatives?: ActionTarget[];
      credentialSubmit?: true;
    }
  | { kind: 'input'; target: ActionTarget; value: string | string[] };

export function paneActionSyncKind(action: PaneAction): Extract<SyncKind, 'click' | 'input'> {
  return action.kind === 'enter' ? 'click' : action.kind;
}

export function actionPage(raw: string): URL | undefined {
  try {
    const url = new URL(raw);
    if (url.username || url.password) return;
    if (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
      return url;
  } catch {
    /* 웹 페이지가 아님 */
  }
}

export function sameActionPage(a: string, b: string): boolean {
  const left = actionPage(a),
    right = actionPage(b);
  return Boolean(left && right && left.href === right.href);
}

function safeActionValue(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 8192 && !v.includes('\0');
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isFraction(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
}

export function parsePaneAction(raw: unknown): PaneAction | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { kind, target, value, alternatives, credentialSubmit } = raw as {
    kind?: unknown;
    target?: unknown;
    value?: unknown;
    alternatives?: unknown;
    credentialSubmit?: unknown;
  };
  if (kind !== 'input' && kind !== 'click' && kind !== 'enter') return;
  const parsed = parseTarget(target);
  if (!parsed) return;
  if (kind === 'click' || kind === 'enter') {
    const fallback =
      kind === 'click' && Array.isArray(alternatives) && alternatives.length <= 3
        ? alternatives
            .map(parseTarget)
            .filter((key): key is ActionTarget =>
              Boolean(key && key.tag === parsed.tag && key.variant === parsed.variant),
            )
        : [];
    return {
      kind,
      target: parsed,
      ...(fallback.length ? { alternatives: fallback } : {}),
      ...(credentialSubmit === true ? { credentialSubmit: true } : {}),
    };
  }
  if (safeActionValue(value)) return { kind, target: parsed, value };
  if (
    Array.isArray(value) &&
    value.length <= 128 &&
    value.every(v => safeActionValue(v) && v.length <= 400)
  ) {
    return { kind, target: parsed, value: [...value] };
  }
}

// 자격 증명 폼은 해당 브라우저 프로필의 세션을 새로 발급하거나 교체합니다.
// 같은 파티션의 두 프레임에 동시에 적용하면 동일한 로그인이 두 번 제출됩니다.
export function actionRecipients<T extends { partition: string }>(
  action: PaneAction,
  sourcePartition: string,
  peers: T[],
): { recipients: T[]; skipped: T[] } {
  if (action.kind === 'input' || !action.credentialSubmit)
    return { recipients: peers, skipped: [] };
  const usedPartitions = new Set([sourcePartition]);
  const recipients: T[] = [],
    skipped: T[] = [];
  for (const peer of peers) {
    if (usedPartitions.has(peer.partition)) skipped.push(peer);
    else {
      usedPartitions.add(peer.partition);
      recipients.push(peer);
    }
  }
  return { recipients, skipped };
}

function parseTarget(target: unknown): ActionTarget | undefined {
  if (!target || typeof target !== 'object') return;
  const { tag, kind: keyKind, key, variant } = target as Partial<ActionTarget>;
  if (
    typeof tag !== 'string' ||
    !/^[a-z][a-z0-9-]{0,48}$/.test(tag) ||
    !keyKind ||
    ![
      'id',
      'data-testid',
      'data-test',
      'name',
      'aria-label',
      'placeholder',
      'href',
      'text',
      'label',
    ].includes(keyKind) ||
    typeof key !== 'string' ||
    !key ||
    key.length > 400 ||
    hasControlChar(key) ||
    typeof variant !== 'string' ||
    variant.length > 256 ||
    variant.includes('\0')
  )
    return;
  return { tag, kind: keyKind, key, variant };
}

// 재현 폴백은 요청 본문, URL에 포함된 자격 증명, 또는 다른 프로필로의
// OAuth/SSO 콜백이 아니라 확정된 GET 목적지만 복사합니다.
export function followableActionURL(raw: string, origin: string): string | undefined {
  if (raw.length > 4096) return;
  const page = actionPage(raw);
  if (!page || page.origin !== origin) return;
  const privateKey =
    /^(?:code|state|samlresponse|relaystate|ticket|assertion|(?:.*[_-])?token|password|passwd|secret|credential|otp|api[_-]?key)$/i;
  if ([...page.searchParams.keys()].some(key => privateKey.test(key))) return;
  try {
    const hash = decodeURIComponent(page.hash);
    if (hash.split(/[?#&]/).some(part => part.includes('=') && privateKey.test(part.split('=')[0])))
      return;
    if (
      /(?:^|\/)(?:oauth2?|saml|sso)(?:\/|$)|\/(?:callback|password-reset|reset-password)(?:\/|$)/i.test(
        page.pathname,
      )
    )
      return;
  } catch {
    return;
  }
  return page.href;
}

export type NavigationComparison = 'same' | 'moving' | 'different' | 'outside';

export function compareNavigation(input: {
  origin: string;
  current: string;
  reference: string;
  loading: boolean;
}): NavigationComparison {
  if (input.loading) return 'moving';
  if (
    actionPage(input.current)?.origin !== input.origin ||
    actionPage(input.reference)?.origin !== input.origin
  )
    return 'outside';
  return sameActionPage(input.current, input.reference) ? 'same' : 'different';
}

// 팔로워는 스스로 문서를 탐색하지 않으므로 리더에서 열린 새 문서는 같은 주소라도
// 다시 엽니다(서버가 폼 제출에 응답할 수 있음). 페이지 내 경로 변경은
// 팔로워의 자체 재현이 아직 해당 주소에 도달하지 못한 경우에만 다시 엽니다.
export function followTarget(input: {
  origin: string;
  current: string;
  reference: string;
  newDocument: boolean;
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

// 리더와 프로필을 공유하는 팔로워는 재현된 동작의 부수 효과인 경우에만
// 리더의 변경 요청을 중복 차단하며, 팔로워 자체의 요청은 그대로 둡니다.
export function repeatsLeaderMutation(input: {
  leaderSentAt?: number;
  replayedAt?: number;
  now: number;
}): boolean {
  return (
    recentlyReplayed(input.leaderSentAt, input.now) && recentlyReplayed(input.replayedAt, input.now)
  );
}

// 레이아웃마다 길이가 다르므로 스크롤 위치는 스크롤 가능한 범위의 비율로 전달합니다.
// `target`은 요소 스크롤러를 지정하며(없으면 페이지 전체),
// `primary`는 이름 없는 앱 셸을 위해 각 레이아웃에서 가장 큰 스크롤 영역을 뜻합니다.
export type ScrollTarget = {
  tag: string;
  kind: 'id' | 'data-testid' | 'aria-label' | 'primary';
  key: string;
};
export type PaneScroll = { x: number; y: number; target?: ScrollTarget };

export function parsePaneScroll(raw: unknown): PaneScroll | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { x, y, target } = raw as { x?: unknown; y?: unknown; target?: unknown };
  if (!isFraction(x) || !isFraction(y)) return;
  if (target === undefined) return { x, y };
  if (!target || typeof target !== 'object') return;
  const { tag, kind, key } = target as Partial<ScrollTarget>;
  if (
    typeof tag !== 'string' ||
    !/^[a-z][a-z0-9-]{0,48}$/.test(tag) ||
    (kind !== 'id' && kind !== 'data-testid' && kind !== 'aria-label' && kind !== 'primary') ||
    typeof key !== 'string' ||
    key.length > 400 ||
    hasControlChar(key)
  )
    return;
  return { x, y, target: { tag, kind, key } };
}
import type { SyncKind } from './settings.ts';
