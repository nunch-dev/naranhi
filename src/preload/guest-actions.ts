// 공용 액션 검증기와 함께 번들링됩니다. 이 프리로드는 격리되어 있으며
// 페이지에 API를 노출하지 않습니다. 자격 증명 값은 IPC를 통해서만 전달됩니다.
import { ipcRenderer } from 'electron';
import {
  actionPage,
  paneActionSyncKind,
  parsePaneAction,
  parsePaneScroll,
  recentlyReplayed,
  sameActionPage,
} from '../shared/actions.ts';
import type { ActionTarget, PaneAction, ScrollTarget } from '../shared/actions.ts';
import { IPC_CHANNELS } from '../shared/ipc.ts';
import type { SyncActions } from '../shared/settings.ts';

(() => {
  type Key = ActionTarget;
  type Action = PaneAction;
  type ScrollKey = ScrollTarget;
  let session: { id: string; origin: string; actions: SyncActions } | undefined;
  let applying = false;
  let replayedAt: number | undefined;
  let implicitEnter: { el: HTMLInputElement; at: number } | undefined;
  const attributes = [
    'data-testid',
    'data-test',
    'name',
    'aria-label',
    'placeholder',
    'id',
    'href',
  ] as const;
  const interactive =
    'button, a[href], input, textarea, select, summary, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="link"], [role="switch"], [role="checkbox"], [role="radio"], [contenteditable]';
  function current() {
    if (!session || window.top !== window) return;
    const page = actionPage(location.href);
    if (page?.origin === session.origin) return page.href;
  }
  function readable(value: string) {
    return value.trim().replace(/\s+/g, ' ');
  }
  function variant(el: HTMLElement) {
    const control =
      el instanceof HTMLInputElement || el instanceof HTMLButtonElement ? el.type : '';
    const form =
      el instanceof HTMLInputElement ||
      el instanceof HTMLButtonElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement
        ? el.form
        : null;
    // 쿼리 문자열(잠재적 비밀값, 토큰)은 디스크립터에 절대 포함하지 않습니다.
    let formTarget = '';
    if (form) {
      try {
        const u = new URL(form.action, location.href);
        formTarget = u.origin + u.pathname;
      } catch {
        return '';
      }
    }
    return [control, el.getAttribute('role') ?? '', formTarget, form?.method ?? ''].join('|');
  }
  function visible(el: HTMLElement) {
    return (
      !el.matches(':disabled') &&
      !el.closest('[inert], [hidden], [aria-hidden="true"], [aria-disabled="true"]') &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility === 'visible'
    );
  }
  function keyOf(el: HTMLElement, kind: Key['kind']) {
    if (kind === 'text')
      return el.matches(interactive) || !el.children.length
        ? readable(el.textContent ?? '').slice(0, 401)
        : '';
    if (kind === 'label') {
      if (!('labels' in el)) return '';
      return readable(
        Array.from((el as HTMLInputElement).labels ?? [], label => label.textContent ?? '').join(
          ' ',
        ),
      );
    }
    return el.getAttribute(kind) ?? '';
  }
  function resolve(key: Key) {
    let found: HTMLElement | undefined;
    for (const e of document.getElementsByTagName(key.tag)) {
      if (
        !(e instanceof HTMLElement) ||
        variant(e) !== key.variant ||
        keyOf(e, key.kind) !== key.key ||
        !visible(e)
      )
        continue;
      if (found) return;
      found = e;
    }
    return found;
  }
  function identify(el: HTMLElement, kind: Action['kind']): Key[] {
    const kinds: readonly Key['kind'][] =
      kind === 'click'
        ? ['data-testid', 'data-test', 'aria-label', 'href', 'text', 'id', 'name', 'label']
        : ['label', ...attributes, 'text'];
    const results: Key[] = [];
    for (const keyKind of kinds) {
      if ((keyKind === 'href' && kind !== 'click') || (keyKind === 'text' && kind !== 'click'))
        continue;
      const candidate = {
        tag: el.localName,
        kind: keyKind,
        key: keyOf(el, keyKind),
        variant: variant(el),
      };
      if (
        parsePaneAction(
          kind === 'input' ? { kind, target: candidate, value: '' } : { kind, target: candidate },
        ) &&
        resolve(candidate) === el
      ) {
        results.push(candidate);
        if (results.length >= (kind === 'click' ? 4 : 1)) break;
      }
    }
    return results;
  }
  function isCredentialSubmit(kind: Action['kind'], el: HTMLElement): boolean {
    if (kind === 'input') return false;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLButtonElement)) return false;
    if (kind === 'click' && el.type !== 'submit' && el.type !== 'image') return false;
    const form = el.form;
    if (!form) return false;
    return Array.from(form.elements).some(
      control =>
        control instanceof HTMLInputElement &&
        (control.type === 'password' ||
          /(?:^|\s)(?:current-password|new-password|one-time-code)(?:\s|$)/i.test(
            control.autocomplete,
          )),
    );
  }
  function publish(kind: Action['kind'], el: HTMLElement, value?: string | string[]) {
    if (applying || !session?.actions[kind === 'enter' ? 'click' : kind] || !current()) return;
    const [target, ...alternatives] = identify(el, kind);
    const event =
      target &&
      parsePaneAction({
        kind,
        target,
        value,
        alternatives,
        credentialSubmit: isCredentialSubmit(kind, el),
      });
    if (event) ipcRenderer.send(IPC_CHANNELS.actionSyncEvent, session.id, location.href, event);
  }
  const allowedInputTypes = new Set([
    'text',
    'password',
    'search',
    'email',
    'tel',
    'url',
    'number',
    'range',
    'date',
    'datetime-local',
    'time',
    'month',
    'week',
    'color',
  ]);
  function editable(el: HTMLElement) {
    if (el instanceof HTMLSelectElement) return !el.disabled;
    if (el instanceof HTMLTextAreaElement) return !el.readOnly;
    if (el instanceof HTMLInputElement) return !el.readOnly && allowedInputTypes.has(el.type);
    return (
      el.isContentEditable &&
      (el.getAttribute('contenteditable') === 'plaintext-only' ||
        (el.getAttribute('contenteditable') === 'true' && el.children.length === 0))
    );
  }
  function onInput(event: Event) {
    const el = event.target;
    if (
      applying ||
      !current() ||
      !event.isTrusted ||
      (event.type === 'input' && (event as InputEvent).isComposing) ||
      !(el instanceof HTMLElement) ||
      !editable(el)
    )
      return;
    if (el instanceof HTMLInputElement && el.type === 'password' && document.activeElement !== el)
      return;
    if (el instanceof HTMLSelectElement) {
      publish('input', el, el.multiple ? Array.from(el.selectedOptions, o => o.value) : el.value);
    } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
      publish('input', el, el.value);
    else publish('input', el, el.textContent ?? '');
  }
  document.addEventListener('input', onInput, true);
  document.addEventListener('compositionend', onInput, true);
  function publishIntent(event: Event) {
    if (applying || !event.isTrusted) return;
    const page = current();
    if (!page || !session) return;
    replayedAt = undefined;
    ipcRenderer.send(IPC_CHANNELS.actionSyncIntent, session.id, page);
  }
  // Electron의 메인 프레임 내비게이션 훅은 페이지 내 히스토리 변경을 취소할 수 없습니다.
  // 여기서는 네이티브 Navigation API를 사용하며, 페이지 API는 절대 덮어쓰지 않습니다.
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener('navigate', event => {
    const userInitiated = 'userInitiated' in event && event.userInitiated;
    if (
      event.cancelable &&
      session &&
      !session.actions.navigation &&
      current() &&
      (applying || (!userInitiated && recentlyReplayed(replayedAt, Date.now())))
    )
      event.preventDefault();
  });
  document.addEventListener('pointerdown', publishIntent, true);
  // 프레임을 직접 스크롤하면 해당 프레임이 다른 프레임이 따라가는 리더가 됩니다.
  for (const type of ['wheel', 'touchstart'] as const)
    document.addEventListener(type, publishIntent, { capture: true, passive: true });
  document.addEventListener(
    'click',
    event => {
      publishIntent(event);
      if (
        applying &&
        session &&
        !session.actions.navigation &&
        event.target instanceof Element &&
        event.target.closest('a[href], area[href]')
      )
        event.preventDefault();
      if (
        applying ||
        !current() ||
        !event.isTrusted ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        !(event.target instanceof HTMLElement || event.target instanceof SVGElement)
      )
        return;
      const candidate = event.target.closest(interactive) ?? event.target;
      if (
        !(candidate instanceof HTMLElement) ||
        (candidate.closest('label') && !candidate.matches(interactive)) ||
        (candidate instanceof HTMLInputElement && ['file', 'hidden'].includes(candidate.type))
      )
        return;
      publish('click', candidate);
    },
    true,
  );
  document.addEventListener(
    'keydown',
    event => {
      publishIntent(event);
      const el = event.target;
      if (
        !applying &&
        session?.actions.click &&
        current() &&
        event.isTrusted &&
        event.key === 'Enter' &&
        !event.isComposing &&
        !event.repeat &&
        el instanceof HTMLInputElement &&
        el.form &&
        editable(el) &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.shiftKey
      ) {
        implicitEnter = { el, at: Date.now() };
      }
    },
    true,
  );
  document.addEventListener(
    'submit',
    event => {
      if (applying && session && !session.actions.navigation) event.preventDefault();
      // 제출 버튼이 있는 암묵적 제출은 이미 click 이벤트를 발생시킵니다.
      // 두 이벤트를 중복 전달하지 않고 버튼이 없는 폼 제출만 여기서 전달합니다.
      const intent = implicitEnter;
      implicitEnter = undefined;
      if (
        event.isTrusted &&
        !event.submitter &&
        intent &&
        Date.now() - intent.at <= 500 &&
        intent.el === document.activeElement &&
        intent.el.form === event.target &&
        editable(intent.el)
      )
        publish('enter', intent.el);
    },
    true,
  );
  function scrollRange(el: Element) {
    const style = getComputedStyle(el);
    return /auto|scroll|overlay/.test(style.overflowY + ' ' + style.overflowX)
      ? Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth)
      : 0;
  }
  // 스크롤 도중 모든 요소를 매번 스캔하면 비용이 크므로,
  // 해당 요소가 페이지에서 사라지거나 스크롤이 멈출 때까지 결과를 유지합니다.
  let primaryScroller: Element | undefined;
  function primary() {
    if (primaryScroller?.isConnected && scrollRange(primaryScroller) > 0) return primaryScroller;
    let range = 0;
    primaryScroller = undefined;
    for (const el of document.body?.querySelectorAll('*') ?? []) {
      const own = scrollRange(el);
      if (own > range) {
        range = own;
        primaryScroller = el;
      }
    }
    return primaryScroller;
  }
  function scrollKey(el: Element): ScrollKey | undefined {
    const sameTag = Array.from(document.getElementsByTagName(el.localName));
    for (const kind of ['id', 'data-testid', 'aria-label'] as const) {
      const key = el.getAttribute(kind);
      if (key && sameTag.filter(e => e.getAttribute(kind) === key).length === 1)
        return { tag: el.localName, kind, key };
    }
    if (el === primary()) return { tag: el.localName, kind: 'primary', key: '' };
  }
  function resolveScroll(key: ScrollKey) {
    if (key.kind === 'primary') return primary();
    const found = Array.from(document.getElementsByTagName(key.tag)).filter(
      e => e.getAttribute(key.kind) === key.key,
    );
    return found.length === 1 ? found[0] : undefined;
  }
  function fraction(offset: number, range: number) {
    return range > 0 ? Math.min(1, Math.max(0, offset / range)) : 0;
  }
  let scrollSource: Element | undefined;
  let scrollQueued = false;
  document.addEventListener(
    'scroll',
    event => {
      if (!session?.actions.scroll || !current()) return;
      const page = document.scrollingElement;
      scrollSource =
        event.target instanceof Element && event.target !== page
          ? event.target
          : (page ?? undefined);
      if (scrollQueued) return;
      scrollQueued = true;
      requestAnimationFrame(() => {
        scrollQueued = false;
        const el = scrollSource;
        if (!el || !session?.actions.scroll || !current()) return;
        const target = el === document.scrollingElement ? undefined : scrollKey(el);
        if (el !== document.scrollingElement && !target) return;
        const scroll = parsePaneScroll({
          x: fraction(el.scrollLeft, el.scrollWidth - el.clientWidth),
          y: fraction(el.scrollTop, el.scrollHeight - el.clientHeight),
          target,
        });
        if (scroll)
          ipcRenderer.send(IPC_CHANNELS.actionSyncScroll, session.id, location.href, scroll);
      });
    },
    true,
  );
  ipcRenderer.on(
    IPC_CHANNELS.actionSyncApplyScroll,
    (_e, id: string, sourceURL: string, raw: unknown) => {
      const page = current(),
        scroll = parsePaneScroll(raw);
      if (
        !page ||
        !session?.actions.scroll ||
        id !== session.id ||
        !sameActionPage(sourceURL, page) ||
        !scroll
      )
        return;
      const el = scroll.target ? resolveScroll(scroll.target) : document.scrollingElement;
      if (!el) return;
      replayedAt = Date.now();
      el.scrollTo({
        left: scroll.x * (el.scrollWidth - el.clientWidth),
        top: scroll.y * (el.scrollHeight - el.clientHeight),
        behavior: 'instant',
      });
    },
  );
  ipcRenderer.on(IPC_CHANNELS.actionSyncConfig, (_e, value: typeof session | null) => {
    if (session?.id !== value?.id) replayedAt = undefined;
    if (session?.id !== value?.id || !value?.actions.click) implicitEnter = undefined;
    if (session?.id !== value?.id || !value?.actions.scroll) scrollSource = undefined;
    session = value ?? undefined;
  });
  ipcRenderer.on(
    IPC_CHANNELS.actionSyncApply,
    (_e, id: string, sourceURL: string, raw: unknown) => {
      const page = current();
      const event = parsePaneAction(raw);
      if (
        !page ||
        !session ||
        id !== session.id ||
        !sameActionPage(sourceURL, page) ||
        !event ||
        !session.actions[paneActionSyncKind(event)] ||
        applying
      )
        return;
      const hits = new Set(
        [event.target, ...(event.kind === 'click' ? (event.alternatives ?? []) : [])]
          .map(resolve)
          .filter((el): el is HTMLElement => Boolean(el)),
      );
      const el = hits.size === 1 ? hits.values().next().value : undefined;
      if (!el || (el instanceof HTMLInputElement && ['file', 'hidden'].includes(el.type))) return;
      replayedAt = Date.now();
      applying = true;
      try {
        if (event.kind === 'click') {
          // 소스 프레임에서 키보드 포커스를 빼앗거나 편집 가능한 컨트롤의
          // OS 선택 창을 또 열지 않도록 클릭 핸들러만 전달합니다.
          if (editable(el))
            el.dispatchEvent(
              new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }),
            );
          else el.click();
        } else if (event.kind === 'enter') {
          if (el instanceof HTMLInputElement && el.form && editable(el)) {
            el.form.requestSubmit();
          }
        } else if (event.kind === 'input' && editable(el)) {
          const { value } = event;
          if (el instanceof HTMLSelectElement) {
            if (
              Array.isArray(value)
                ? !el.multiple || value.some(v => !Array.from(el.options).some(o => o.value === v))
                : el.multiple || !Array.from(el.options).some(o => o.value === value)
            )
              return;
            if (Array.isArray(value))
              for (const option of el.options) option.selected = value.includes(option.value);
            else el.value = value;
          } else if (typeof value !== 'string') return;
          else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
            if (el.maxLength >= 0 && value.length > el.maxLength) return;
            const proto =
              el instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const previous = el.value;
            const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
            if (!descriptor?.set) return;
            descriptor.set.call(el, value);
            if (el.value !== value) {
              descriptor.set.call(el, previous);
              return;
            }
          } else el.textContent = value;
          el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          if (
            el instanceof HTMLSelectElement ||
            (el instanceof HTMLInputElement &&
              !['text', 'password', 'search', 'email', 'tel', 'url', 'number'].includes(el.type))
          ) {
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      } finally {
        applying = false;
      }
    },
  );

  type FoldGuideOverlayPayload = {
    axis: 'vertical' | 'horizontal';
    positions: number[];
    hingeWidth: number;
    scale: number;
  };

  function parseFoldGuidePayload(raw: unknown): FoldGuideOverlayPayload | null {
    if (!raw || typeof raw !== 'object') return null;
    const input = raw as {
      axis?: unknown;
      positions?: unknown;
      hingeWidth?: unknown;
      scale?: unknown;
    };
    if (input.axis !== 'vertical' && input.axis !== 'horizontal') return null;
    if (!Array.isArray(input.positions)) return null;
    const positions = input.positions
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1)
      .slice(0, 4);
    if (!positions.length) return null;
    const hingeWidth =
      typeof input.hingeWidth === 'number' && Number.isFinite(input.hingeWidth)
        ? Math.min(120, Math.max(0, input.hingeWidth))
        : 0;
    const scale =
      typeof input.scale === 'number' && Number.isFinite(input.scale)
        ? Math.min(1, Math.max(0.2, input.scale))
        : 1;
    return { axis: input.axis, positions, hingeWidth, scale };
  }

  function setImportantStyles(el: HTMLElement, styles: Record<string, string>) {
    for (const [prop, val] of Object.entries(styles)) {
      el.style.setProperty(prop, val, 'important');
    }
  }

  let foldHost: HTMLDivElement | undefined;
  let foldRoot: ShadowRoot | undefined;
  let activeFoldGuide: FoldGuideOverlayPayload | null = null;
  let foldDeferredBound = false;

  function renderFoldGuideOverlay(guide: FoldGuideOverlayPayload | null) {
    activeFoldGuide = guide;
    const rootEl = document.documentElement;
    if (!rootEl) {
      if (!foldDeferredBound) {
        foldDeferredBound = true;
        window.addEventListener(
          'DOMContentLoaded',
          () => {
            foldDeferredBound = false;
            renderFoldGuideOverlay(activeFoldGuide);
          },
          { once: true },
        );
      }
      return;
    }
    if (!guide) {
      foldHost?.remove();
      foldHost = undefined;
      foldRoot = undefined;
      return;
    }
    if (!foldHost || !foldHost.isConnected || !foldRoot) {
      foldHost?.remove();
      foldHost = document.createElement('div');
      foldHost.setAttribute('data-pane-workbench-fold-guide', 'true');
      foldHost.setAttribute('aria-hidden', 'true');
      setImportantStyles(foldHost, {
        position: 'fixed',
        inset: '0',
        'pointer-events': 'none',
        'user-select': 'none',
        'z-index': '2147483647',
        overflow: 'hidden',
        background: 'transparent',
        margin: '0',
        padding: '0',
        border: '0',
      });
      foldRoot = foldHost.attachShadow({ mode: 'closed' });
      rootEl.appendChild(foldHost);
    }
    foldHost.setAttribute('data-fold-axis', guide.axis);
    foldHost.setAttribute('data-fold-count', String(guide.positions.length));
    while (foldRoot.firstChild) foldRoot.removeChild(foldRoot.firstChild);

    const inv = 1 / guide.scale;
    const isVertical = guide.axis === 'vertical';
    const lineThickness = Math.max(1.25, 1.5 * inv).toFixed(2);
    const borderWidth = Math.max(1, inv).toFixed(2);
    const dash = Math.round(6 * inv);
    const gap = Math.round(4 * inv);
    const shadowBlur = Math.max(1, inv).toFixed(2);
    const bandBreadth = Math.round(14 * inv);
    const edgeOffset = Math.round(6 * inv);
    const fontSize = Math.round(11.5 * inv);
    const padY = Math.round(3 * inv);
    const padX = Math.round(7 * inv);

    guide.positions.forEach((pos, idx) => {
      const pct = `${(pos * 100).toFixed(4)}%`;
      const band = document.createElement('div');
      const axisStyles: Record<string, string> = isVertical
        ? {
            position: 'fixed',
            top: '0',
            bottom: '0',
            left: pct,
            transform: 'translateX(-50%)',
            'pointer-events': 'none',
            width: guide.hingeWidth > 0 ? `${guide.hingeWidth}px` : `${bandBreadth}px`,
            background:
              guide.hingeWidth > 0
                ? 'rgba(99, 102, 241, 0.14)'
                : 'linear-gradient(90deg, rgba(99, 102, 241, 0), rgba(99, 102, 241, 0.18), rgba(99, 102, 241, 0))',
          }
        : {
            position: 'fixed',
            left: '0',
            right: '0',
            top: pct,
            transform: 'translateY(-50%)',
            'pointer-events': 'none',
            height: guide.hingeWidth > 0 ? `${guide.hingeWidth}px` : `${bandBreadth}px`,
            background:
              guide.hingeWidth > 0
                ? 'rgba(99, 102, 241, 0.14)'
                : 'linear-gradient(180deg, rgba(99, 102, 241, 0), rgba(99, 102, 241, 0.18), rgba(99, 102, 241, 0))',
          };
      if (guide.hingeWidth > 0) {
        axisStyles['box-sizing'] = 'border-box';
        if (isVertical) {
          axisStyles['border-left'] = `${borderWidth}px dashed rgba(99, 102, 241, 0.72)`;
          axisStyles['border-right'] = `${borderWidth}px dashed rgba(99, 102, 241, 0.72)`;
        } else {
          axisStyles['border-top'] = `${borderWidth}px dashed rgba(99, 102, 241, 0.72)`;
          axisStyles['border-bottom'] = `${borderWidth}px dashed rgba(99, 102, 241, 0.72)`;
        }
      }
      setImportantStyles(band, axisStyles);
      foldRoot!.appendChild(band);

      const line = document.createElement('div');
      setImportantStyles(
        line,
        isVertical
          ? {
              position: 'fixed',
              top: '0',
              bottom: '0',
              left: pct,
              transform: 'translateX(-50%)',
              width: `${lineThickness}px`,
              'pointer-events': 'none',
              background: `repeating-linear-gradient(to bottom, #6366f1 0 ${dash}px, transparent ${dash}px ${dash + gap}px)`,
              filter: `drop-shadow(0 0 ${shadowBlur}px rgba(255, 255, 255, 0.85))`,
            }
          : {
              position: 'fixed',
              left: '0',
              right: '0',
              top: pct,
              transform: 'translateY(-50%)',
              height: `${lineThickness}px`,
              'pointer-events': 'none',
              background: `repeating-linear-gradient(to right, #6366f1 0 ${dash}px, transparent ${dash}px ${dash + gap}px)`,
              filter: `drop-shadow(0 0 ${shadowBlur}px rgba(255, 255, 255, 0.85))`,
            },
      );
      foldRoot!.appendChild(line);

      const tag = document.createElement('span');
      tag.textContent =
        guide.hingeWidth > 0 ? '힌지' : guide.positions.length > 1 ? `접힘선 ${idx + 1}` : '접힘선';
      setImportantStyles(
        tag,
        isVertical
          ? {
              position: 'fixed',
              top: `${edgeOffset}px`,
              left: pct,
              transform: 'translateX(-50%)',
              'font-family': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
              'font-size': `${fontSize}px`,
              'font-weight': '600',
              'line-height': '1',
              'white-space': 'nowrap',
              padding: `${padY}px ${padX}px`,
              'border-radius': '999px',
              background: 'rgba(15, 23, 42, 0.78)',
              color: '#e0e7ff',
              border: `${borderWidth}px solid rgba(129, 140, 248, 0.7)`,
              'pointer-events': 'none',
            }
          : {
              position: 'fixed',
              left: `${edgeOffset}px`,
              top: pct,
              transform: 'translateY(-50%)',
              'font-family': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
              'font-size': `${fontSize}px`,
              'font-weight': '600',
              'line-height': '1',
              'white-space': 'nowrap',
              padding: `${padY}px ${padX}px`,
              'border-radius': '999px',
              background: 'rgba(15, 23, 42, 0.78)',
              color: '#e0e7ff',
              border: `${borderWidth}px solid rgba(129, 140, 248, 0.7)`,
              'pointer-events': 'none',
            },
      );
      foldRoot!.appendChild(tag);
    });
  }

  ipcRenderer.on(IPC_CHANNELS.foldGuideSet, (_e, raw: unknown) => {
    if (window.top !== window) return;
    renderFoldGuideOverlay(parseFoldGuidePayload(raw));
  });
})();
