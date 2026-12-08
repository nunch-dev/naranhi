import * as React from 'react';
import { initialDevices } from '../shared/devices.ts';
import {
  defaultFrameScale,
  dragFrameScale,
  fitAllFramesScales,
  fitFrame,
  fitWindowScale,
  MIN_FRAME_WIDTH,
  stepFrameScale,
} from '../shared/frames.ts';
import type { FrameSize } from '../shared/frames.ts';
import { layoutHorizontalStrip, previewHorizontalStrip, reorderHorizontalIndex, STRIP_GAP } from '../shared/grid-layout.ts';
import type { StripItem, StripPlacement } from '../shared/grid-layout.ts';
import { paneGrid } from '../shared/model.ts';
import type { AppSettings, PaneItem, PaneState, ThemePreference } from './types.ts';
import { TopBar } from './components/TopBar.tsx';
import { ConsolePanel, useConsoleFeed } from './components/ConsolePanel.tsx';
import { PresetTray } from './components/PresetTray.tsx';
import { FRAME_JUMP_HEIGHT, FrameJumpNav } from './components/FrameJumpNav.tsx';
import { PaneCard } from './components/PaneCard.tsx';
import { OptionsPage } from './components/OptionsPage.tsx';
import { UserAgentDialog } from './components/UserAgentDialog.tsx';
import { consolePaneLabel } from '../shared/pane-label.ts';
import { TooltipProvider } from './components/ui/tooltip.tsx';

const FRAME_FOOTER_HEIGHT = 36;
const RESPONSIVE_CARD_CHROME_HEIGHT = paneGrid.toolsHeight + FRAME_FOOTER_HEIGHT;
const themeOrder: readonly ThemePreference[] = ['system', 'light', 'dark'];
const scaleMultipliers: Record<AppSettings['scalePreset'], number> = {
  compact: 0.82,
  standard: 1,
  large: 1.18,
};

const defaultAppSettings: AppSettings = {
  theme: 'system',
  showGrid: true,
  showFoldGuides: true,
  scalePreset: 'standard',
  gridCompaction: 'vertical',
  syncActions: { scroll: true, click: true, input: true, navigation: true },
  defaultMode: 'responsive',
  defaultUrl: '',
  defaultDevices: [...initialDevices],
  customPresets: [],
};

let bufferedState: PaneState | null = null;
let stateListener: ((state: PaneState) => void) | null = null;
let openOptionsListener: (() => void) | null = null;
let pendingOpenOptions = false;

window.pane.subscribe(next => {
  bufferedState = next;
  stateListener?.(next);
});
window.pane.onOpenOptions(() => {
  if (openOptionsListener) openOptionsListener();
  else pendingOpenOptions = true;
});

export function App() {
  const [paneState, setPaneState] = React.useState<PaneState | null>(() => bufferedState);
  const [urlInput, setUrlInput] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [selectedPresetId, setSelectedPresetId] = React.useState('');
  const [presetOpen, setPresetOpen] = React.useState(false);
  const [capturingAll, setCapturingAll] = React.useState(false);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const [consoleOpen, setConsoleOpen] = React.useState(false);
  const [userAgentPaneId, setUserAgentPaneId] = React.useState<string | null>(null);
  const userAgentIndex = userAgentPaneId ? (paneState?.items ?? []).findIndex(item => item.id === userAgentPaneId) : -1;
  const overlayOpen = optionsOpen || presetOpen || userAgentIndex >= 0;
  const consoleFeed = useConsoleFeed();
  const [optionsFeedback, setOptionsFeedback] = React.useState('');
  const [systemLight, setSystemLight] = React.useState(() => window.matchMedia('(prefers-color-scheme: light)').matches);
  const [scales, setScales] = React.useState<Map<string, number>>(() => new Map());
  const [fitMode, setFitMode] = React.useState<'manual' | 'fit-all' | 'fit-height'>('manual');
  const [canvasSize, setCanvasSize] = React.useState({ width: 1200, height: 680 });
  const [dragPreview, setDragPreview] = React.useState<{
    id: string;
    originX: number;
    targetIndex: number;
  } | null>(null);
  const [optimisticOrderIds, setOptimisticOrderIds] = React.useState<string[] | null>(null);
  const [resizing, setResizing] = React.useState(false);

  const canvasRef = React.useRef<HTMLDivElement>(null);
  const panesRef = React.useRef<HTMLElement>(null);
  const placeholderRef = React.useRef<HTMLDivElement>(null);
  const urlInputRef = React.useRef<HTMLInputElement>(null);
  const feedbackTimerRef = React.useRef<number | undefined>(undefined);
  const sceneScheduledRef = React.useRef(false);
  const pendingMoveRef = React.useRef<{ expectedIds: string[] } | null>(null);
  const previousModeRef = React.useRef<'responsive' | 'sessions' | undefined>(undefined);
  const previousUrlRef = React.useRef('');
  const previousActionAddressRef = React.useRef<string | undefined>(undefined);
  const optionsOpenRef = React.useRef(false);
  const presetOpenRef = React.useRef(false);
  const resizingRef = React.useRef(false);
  const modeRef = React.useRef<'responsive' | 'sessions'>('responsive');
  const resizeDragRef = React.useRef<{
    id: string;
    pointer: number;
    x: number;
    y: number;
    start: number;
    screen: FrameSize;
  } | null>(null);
  const stripDragRef = React.useRef<{
    id: string;
    pointer: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    floatX: number;
    lastClientX: number;
    cardW: number;
    cardH: number;
    startScrollLeft: number;
    active: boolean;
    targetIndex: number;
    initialIndex: number;
    items: StripItem[];
  } | null>(null);
  const dragScrollDirRef = React.useRef(0);
  const dragScrollFrameRef = React.useRef(0);

  optionsOpenRef.current = optionsOpen;
  presetOpenRef.current = presetOpen;
  resizingRef.current = resizing;
  modeRef.current = paneState?.mode ?? 'responsive';

  const settings = paneState?.settings ?? defaultAppSettings;
  const mode = paneState?.mode ?? 'responsive';
  const items = paneState?.items ?? [];
  const jumpHeight = mode === 'responsive' && items.length > 0 ? FRAME_JUMP_HEIGHT : 0;
  const themePreference = settings.theme;
  const resolvedTheme = themePreference === 'system' ? (systemLight ? 'light' : 'dark') : themePreference;

  React.useEffect(() => {
    document.body.classList.toggle('macos', navigator.platform.startsWith('Mac'));
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (e: MediaQueryListEvent) => setSystemLight(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  React.useEffect(() => {
    document.documentElement.dataset.themeMode = themePreference;
    document.documentElement.dataset.theme = resolvedTheme;
  }, [themePreference, resolvedTheme]);

  React.useEffect(() => {
    const handleState = (next: PaneState) => {
      setPaneState(next);
      if (next.url !== previousUrlRef.current) {
        previousUrlRef.current = next.url;
        setUrlInput(next.url);
      }
      if (
        next.mode === 'responsive' &&
        next.actionAddress &&
        (previousActionAddressRef.current !== next.actionAddress || previousModeRef.current !== next.mode) &&
        document.activeElement !== urlInputRef.current
      ) {
        setUrlInput(next.actionAddress);
      }
      if (
        document.activeElement !== urlInputRef.current &&
        !next.actionAddress &&
        previousActionAddressRef.current &&
        next.mode === 'responsive'
      ) {
        setUrlInput(next.url);
      }
      previousActionAddressRef.current = next.actionAddress;

      if (previousModeRef.current !== next.mode && canvasRef.current) {
        canvasRef.current.scrollLeft = 0;
        canvasRef.current.scrollTop = 0;
      }
      previousModeRef.current = next.mode;

      setSelectedPresetId(prev =>
        next.presets.some(p => p.id === prev)
          ? prev
          : next.presets.find(p => p.id === initialDevices[0]?.id)?.id ?? next.presets[0]?.id ?? ''
      );

      if (next.mode === 'responsive') {
        const validIds = new Set(next.items.map(i => i.id));
        setScales(prev => {
          let changed = false;
          for (const key of prev.keys()) if (!validIds.has(key)) changed = true;
          if (!changed) return prev;
          const nextMap = new Map<string, number>();
          for (const [k, v] of prev) if (validIds.has(k)) nextMap.set(k, v);
          return nextMap;
        });
      }

      if (pendingMoveRef.current) {
        const incomingIds = next.items.map(i => i.id);
        const expectedIds = pendingMoveRef.current.expectedIds;
        const sameSet =
          incomingIds.length === expectedIds.length &&
          expectedIds.every(id => incomingIds.includes(id));
        const matchedOrder =
          sameSet && incomingIds.every((id, index) => id === expectedIds[index]);
        if (next.mode !== 'responsive' || !sameSet || matchedOrder) {
          pendingMoveRef.current = null;
          setOptimisticOrderIds(null);
        }
      }
    };
    stateListener = handleState;
    if (bufferedState) handleState(bufferedState);
    return () => {
      stateListener = null;
    };
  }, []);

  const showOptionsFeedback = React.useCallback((message: string, isError = false) => {
    setOptionsFeedback(message);
    const el = document.getElementById('options-feedback');
    if (el) el.style.color = isError ? 'var(--error)' : 'var(--accent-ink)';
    window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setOptionsFeedback(''), 2800);
  }, []);

  const command = React.useCallback(
    async (action: string, arg?: unknown, extra?: unknown) => {
      try {
        setNotice('');
        return await window.pane.command(action, arg, extra);
      } catch (error) {
        const msg = (error instanceof Error ? error.message : '요청을 완료하지 못했어요.').replace(/^.*?Error: /, '');
        if (optionsOpenRef.current) showOptionsFeedback(msg, true);
        else setNotice(msg);
        return undefined;
      }
    },
    [showOptionsFeedback]
  );

  const syncFrames = React.useCallback(() => {
    if (sceneScheduledRef.current) return;
    sceneScheduledRef.current = true;
    window.setTimeout(() => {
      sceneScheduledRef.current = false;
      const canvas = canvasRef.current;
      const panes = panesRef.current;
      if (!canvas || !panes || modeRef.current !== 'responsive') return;
      const area = canvas.getBoundingClientRect();
      const frames = Array.from(panes.querySelectorAll<HTMLElement>('.pane-card')).map(card => {
        const box = card.querySelector('.frame-preview')!.getBoundingClientRect();
        return {
          id: card.dataset.pane,
          rect: { x: box.x - area.x, y: box.y - area.y, width: box.width, height: box.height },
        };
      });
      void window.pane
        .command('frame-scene', {
          viewport: { x: area.x, y: area.y, width: canvas.clientWidth, height: canvas.clientHeight },
          frames,
          dragging:
            resizingRef.current ||
            Boolean(stripDragRef.current?.active) ||
            presetOpenRef.current ||
            optionsOpenRef.current,
        })
        .catch(() => {});
    });
  }, []);

  const setOptions = React.useCallback(
    (open: boolean) => {
      setOptionsOpen(open);
      optionsOpenRef.current = open;
      if (open) {
        setPresetOpen(false);
        presetOpenRef.current = false;
      }
    },
    []
  );

  React.useLayoutEffect(() => {
    void command('overlay', overlayOpen);
    syncFrames();
  }, [command, overlayOpen, syncFrames]);

  React.useLayoutEffect(() => {
    void command('console-dock', consoleOpen);
  }, [command, consoleOpen]);

  const closeUserAgent = () => {
    if (!userAgentPaneId) return;
    setUserAgentPaneId(null);
    document.querySelector<HTMLElement>(`[data-pane="${CSS.escape(userAgentPaneId)}"] [data-action="user-agent"]`)?.focus();
  };

  const setConsoleDock = (open: boolean) => {
    setConsoleOpen(open);
    if (!open) document.getElementById('console-toggle')?.focus();
  };

  React.useEffect(() => {
    openOptionsListener = () => setOptions(!optionsOpenRef.current);
    if (pendingOpenOptions) {
      pendingOpenOptions = false;
      openOptionsListener();
    }
    return () => {
      openOptionsListener = null;
    };
  }, [setOptions]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setOptions(!optionsOpenRef.current);
      } else if (e.key === 'Escape' && optionsOpenRef.current) {
        e.preventDefault();
        setOptions(false);
        document.getElementById('options-toggle')?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [setOptions]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      setCanvasSize({ width: canvas.clientWidth, height: canvas.clientHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (paneState?.mode !== 'responsive' || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const nav = e.target instanceof Element ? e.target.closest<HTMLElement>('.frame-jump-nav') : null;
      const scroller = nav ? nav.querySelector<HTMLElement>('.frame-jump-chips') : canvas;
      if (!scroller || (nav && scroller.scrollWidth <= scroller.clientWidth)) return;
      e.preventDefault();
      const distance =
        e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * scroller.clientWidth : e.deltaY;
      scroller.scrollLeft += distance;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [paneState?.mode]);

  const capacity = React.useMemo(
    () => ({
      width: Math.max(0, canvasSize.width - 40),
      height: Math.max(0, canvasSize.height - jumpHeight - (RESPONSIVE_CARD_CHROME_HEIGHT + 32)),
    }),
    [canvasSize, jumpHeight]
  );

  const scaleMultiplier = scaleMultipliers[settings.scalePreset] ?? 1;

  const computedFrames = React.useMemo(() => {
    const items = paneState?.items ?? [];
    const autoFitScales =
      fitMode === 'fit-all'
        ? fitAllFramesScales(
            items.map(i => i.preset?.screen ?? { width: MIN_FRAME_WIDTH, height: 240 }),
            capacity,
            STRIP_GAP
          )
        : null;
    const list = items.map((item, idx) => {
      const screen = item.preset?.screen;
      if (!screen) return { width: MIN_FRAME_WIDTH, height: 240, scale: 1 };
      const targetScale =
        fitMode === 'fit-all'
          ? (autoFitScales?.[idx] ?? defaultFrameScale(screen) * scaleMultiplier)
          : fitMode === 'fit-height'
            ? fitWindowScale(screen, capacity)
            : scales.get(item.id) ?? defaultFrameScale(screen) * scaleMultiplier;
      return fitFrame(screen, capacity, targetScale);
    });
    const baseStripItems: StripItem[] = items.map((item, i) => ({
      id: item.id,
      width: Math.max(MIN_FRAME_WIDTH, list[i].width),
      height: list[i].height + RESPONSIVE_CARD_CHROME_HEIGHT,
    }));
    let orderedStripItems = baseStripItems;
    if (optimisticOrderIds && optimisticOrderIds.length === baseStripItems.length) {
      const byId = new Map(baseStripItems.map(item => [item.id, item]));
      const reordered = optimisticOrderIds
        .map(id => byId.get(id))
        .filter((item): item is StripItem => Boolean(item));
      if (reordered.length === baseStripItems.length) {
        orderedStripItems = reordered;
      }
    }
    const strip = layoutHorizontalStrip(orderedStripItems, STRIP_GAP);
    const placementById = new Map<string, StripPlacement>();
    if (dragPreview && orderedStripItems.some(i => i.id === dragPreview.id)) {
      const preview = previewHorizontalStrip(orderedStripItems, dragPreview.id, dragPreview.targetIndex, STRIP_GAP);
      for (const p of preview.placements) {
        placementById.set(
          p.id,
          p.id === dragPreview.id ? { ...p, x: dragPreview.originX } : p
        );
      }
    } else {
      for (const p of strip.placements) {
        placementById.set(p.id, p);
      }
    }
    return { frames: list, stripItems: orderedStripItems, strip, placementById };
  }, [paneState?.items, capacity, scales, scaleMultiplier, fitMode, optimisticOrderIds, dragPreview]);

  React.useLayoutEffect(() => {
    if (stripDragRef.current?.active && panesRef.current) {
      const sd = stripDragRef.current;
      const card = panesRef.current.querySelector<HTMLElement>(`.pane-card[data-pane="${sd.id}"]`);
      if (card) card.style.transform = `translate3d(${sd.floatX}px, 0, 0)`;
    }
    syncFrames();
  }, [computedFrames, paneState?.mode, paneState?.items, consoleOpen, syncFrames]);

  const displayedScale = (id: string, screen: FrameSize) => {
    const idx = paneState?.items.findIndex(i => i.id === id) ?? -1;
    return (
      (idx >= 0 ? computedFrames.frames[idx]?.scale : undefined) ??
      fitFrame(screen, capacity, scales.get(id) ?? defaultFrameScale(screen) * scaleMultiplier).scale
    );
  };

  const snapshotManualScales = (overrideId?: string, overrideScale?: number) => {
    const currentItems = paneState?.items ?? [];
    setScales(prev => {
      const next = fitMode === 'manual' ? new Map(prev) : new Map<string, number>();
      if (fitMode !== 'manual') {
        currentItems.forEach((it, idx) => {
          const displayed = computedFrames.frames[idx]?.scale;
          if (displayed && Number.isFinite(displayed)) next.set(it.id, displayed);
        });
      }
      if (overrideId !== undefined) {
        if (overrideScale !== undefined) next.set(overrideId, overrideScale);
        else next.delete(overrideId);
      }
      return next;
    });
    if (fitMode !== 'manual') setFitMode('manual');
  };

  const startResize = (item: PaneItem, screen: FrameSize, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || resizeDragRef.current || stripDragRef.current) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.focus({ preventScroll: true });
    try {
      target.setPointerCapture(e.pointerId);
    } catch {}
    const startScale = displayedScale(item.id, screen);
    if (fitMode !== 'manual') snapshotManualScales(item.id, startScale);
    resizeDragRef.current = {
      id: item.id,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      start: startScale,
      screen,
    };
    resizingRef.current = true;
    setResizing(true);
    syncFrames();
  };

  const stepResize = (item: PaneItem, screen: FrameSize, e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'Home'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Home') {
      resetScale(item.id);
      return;
    }
    const start = displayedScale(item.id, screen);
    const step = ['ArrowUp', 'ArrowRight'].includes(e.key) ? 0.05 : -0.05;
    const clamped = fitFrame(screen, capacity, start + step).scale;
    snapshotManualScales(item.id, clamped);
  };

  const resetScale = (id: string) => {
    if (fitMode !== 'manual') {
      snapshotManualScales(id, undefined);
      return;
    }
    setScales(prev => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  };

  const zoomStep = (item: PaneItem, screen: FrameSize, direction: 1 | -1) => {
    const start = displayedScale(item.id, screen);
    const nextScale = fitFrame(screen, capacity, stepFrameScale(start, direction)).scale;
    snapshotManualScales(item.id, nextScale);
  };

  const fitWindowSingle = (item: PaneItem, screen: FrameSize) => {
    snapshotManualScales(item.id, fitWindowScale(screen, capacity));
  };

  const actualSizeSingle = (item: PaneItem, screen: FrameSize) => {
    snapshotManualScales(item.id, fitFrame(screen, capacity, 1).scale);
  };

  const applyAllScale = (targetScale: number) => {
    const next = new Map<string, number>();
    for (const it of paneState?.items ?? []) {
      const scr = it.preset?.screen;
      if (scr) next.set(it.id, fitFrame(scr, capacity, targetScale).scale);
    }
    setFitMode('manual');
    setScales(next);
  };

  const applyStripPlacements = React.useCallback((placements: ReturnType<typeof layoutHorizontalStrip>['placements'], draggedId?: string) => {
    const panes = panesRef.current;
    if (!panes) return;
    const byId = new Map(placements.map(p => [p.id, p]));
    for (const card of panes.querySelectorAll<HTMLElement>('.pane-card')) {
      const id = card.dataset.pane;
      const pos = id ? byId.get(id) : undefined;
      if (pos && id !== draggedId) {
        card.style.transform = `translate3d(${pos.x}px, 0, 0)`;
      }
    }
  }, []);

  const updateStripDragPosition = React.useCallback(
    (clientX: number) => {
      const sd = stripDragRef.current;
      const canvas = canvasRef.current;
      const panes = panesRef.current;
      if (!sd || !canvas || !panes) return;
      const card = panes.querySelector<HTMLElement>(`.pane-card[data-pane="${sd.id}"]`);
      if (!card) return;

      const floatX = Math.max(
        0,
        Math.round(sd.originX + (clientX - sd.startClientX) + (canvas.scrollLeft - sd.startScrollLeft))
      );
      sd.floatX = floatX;
      sd.lastClientX = clientX;
      card.style.transform = `translate3d(${floatX}px, 0, 0)`;

      const basePlacements = layoutHorizontalStrip(sd.items, STRIP_GAP).placements;
      const panesRect = panes.getBoundingClientRect();
      const pointerX = Math.max(0, clientX - panesRect.left);
      const nextIndex = reorderHorizontalIndex(basePlacements, sd.id, pointerX);
      const preview = previewHorizontalStrip(sd.items, sd.id, nextIndex, STRIP_GAP);
      const landed = preview.placements.find(p => p.id === sd.id);
      if (landed && placeholderRef.current) {
        placeholderRef.current.style.transform = `translate3d(${landed.x}px, 0, 0)`;
      }
      applyStripPlacements(preview.placements, sd.id);
      if (nextIndex !== sd.targetIndex) {
        sd.targetIndex = nextIndex;
        setDragPreview({ id: sd.id, originX: sd.originX, targetIndex: nextIndex });
      }
    },
    [applyStripPlacements]
  );

  const runStripDragScroll = React.useCallback(() => {
    dragScrollFrameRef.current = 0;
    const canvas = canvasRef.current;
    const sd = stripDragRef.current;
    if (!canvas || !sd?.active || !dragScrollDirRef.current) return;
    canvas.scrollLeft += dragScrollDirRef.current * 14;
    updateStripDragPosition(sd.lastClientX);
    dragScrollFrameRef.current = requestAnimationFrame(runStripDragScroll);
  }, [updateStripDragPosition]);

  const activateStripDrag = React.useCallback(
    (card: HTMLElement) => {
      const d = stripDragRef.current;
      const ph = placeholderRef.current;
      if (!d || d.active) return;
      d.active = true;
      d.floatX = d.originX;
      if (ph) {
        ph.style.transition = 'none';
        ph.hidden = false;
        ph.style.width = `${d.cardW}px`;
        ph.style.height = `${d.cardH}px`;
        ph.style.transform = `translate3d(${d.originX}px, 0, 0)`;
        void ph.offsetWidth;
        ph.style.transition = '';
      }
      card.classList.add('grid-dragging');
      canvasRef.current?.classList.add('reordering');
      setDragPreview({ id: d.id, originX: d.originX, targetIndex: d.targetIndex });
      syncFrames();
    },
    [syncFrames]
  );

  const finishStripDrag = React.useCallback(() => {
    const d = stripDragRef.current;
    if (!d) return;
    stripDragRef.current = null;
    dragScrollDirRef.current = 0;
    if (dragScrollFrameRef.current) cancelAnimationFrame(dragScrollFrameRef.current);
    dragScrollFrameRef.current = 0;
    if (placeholderRef.current) placeholderRef.current.hidden = true;
    canvasRef.current?.classList.remove('reordering');
    const panes = panesRef.current;
    if (panes) {
      for (const c of panes.querySelectorAll('.pane-card')) c.classList.remove('grid-dragging');
    }
    if (d.active) {
      const preview = previewHorizontalStrip(d.items, d.id, d.targetIndex, STRIP_GAP);
      applyStripPlacements(preview.placements);
      if (d.targetIndex !== d.initialIndex) {
        const targetId = d.items[d.targetIndex]?.id;
        const nextOrderIds = preview.placements.map(p => p.id);
        if (targetId && targetId !== d.id) {
          const token = { expectedIds: nextOrderIds };
          pendingMoveRef.current = token;
          setOptimisticOrderIds(nextOrderIds);
          void command('frame-move', d.id, targetId).finally(() => {
            window.setTimeout(() => {
              if (pendingMoveRef.current === token) {
                pendingMoveRef.current = null;
                setOptimisticOrderIds(null);
              }
            }, 150);
          });
        }
      }
    }
    setDragPreview(null);
    syncFrames();
  }, [applyStripPlacements, command, syncFrames]);

  const startStripDrag = (id: string, e: React.PointerEvent<HTMLElement>) => {
    if (paneState?.mode !== 'responsive' || e.button !== 0 || stripDragRef.current || resizeDragRef.current) return;
    const targetEl = e.target instanceof Element ? e.target : null;
    if (targetEl?.closest('button, select, input')) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const initialIndex = computedFrames.stripItems.findIndex(i => i.id === id);
    const placement = computedFrames.placementById.get(id);
    if (initialIndex < 0 || !placement) return;
    e.preventDefault();
    stripDragRef.current = {
      id,
      pointer: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: placement.x,
      floatX: placement.x,
      lastClientX: e.clientX,
      cardW: placement.width,
      cardH: placement.height,
      startScrollLeft: canvas.scrollLeft,
      active: false,
      targetIndex: initialIndex,
      initialIndex,
      items: computedFrames.stripItems,
    };
    if (targetEl?.closest('.frame-reorder')) {
      const card = panesRef.current?.querySelector<HTMLElement>(`.pane-card[data-pane="${id}"]`);
      if (card) activateStripDrag(card);
    }
  };

  React.useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const rd = resizeDragRef.current;
      if (rd && e.pointerId === rd.pointer) {
        const value = dragFrameScale(rd.start, rd.screen, e.clientX - rd.x, e.clientY - rd.y);
        const clamped = fitFrame(rd.screen, capacity, value).scale;
        setScales(prev => new Map(prev).set(rd.id, clamped));
        return;
      }

      const sd = stripDragRef.current;
      if (!sd || e.pointerId !== sd.pointer) return;
      const canvas = canvasRef.current;
      const card = panesRef.current?.querySelector<HTMLElement>(`.pane-card[data-pane="${sd.id}"]`);
      if (!canvas || !card) {
        finishStripDrag();
        return;
      }
      const dx = e.clientX - sd.startClientX;
      const dy = e.clientY - sd.startClientY;
      if (!sd.active) {
        if (Math.hypot(dx, dy) < 4) return;
        activateStripDrag(card);
      }

      const area = canvas.getBoundingClientRect();
      dragScrollDirRef.current = e.clientX - area.left < 44 ? -1 : area.right - e.clientX < 44 ? 1 : 0;
      if (dragScrollDirRef.current && !dragScrollFrameRef.current) {
        dragScrollFrameRef.current = requestAnimationFrame(runStripDragScroll);
      }
      updateStripDragPosition(e.clientX);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (resizeDragRef.current?.pointer === e.pointerId) {
        resizeDragRef.current = null;
        resizingRef.current = false;
        setResizing(false);
        syncFrames();
      }
      if (stripDragRef.current?.pointer === e.pointerId) {
        finishStripDrag();
      }
    };

    const onBlur = () => {
      if (resizeDragRef.current) {
        resizeDragRef.current = null;
        resizingRef.current = false;
        setResizing(false);
        syncFrames();
      }
      if (stripDragRef.current) finishStripDrag();
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [activateStripDrag, capacity, finishStripDrag, runStripDragScroll, syncFrames, updateStripDragPosition]);

  const jumpToFrame = (id: string) => {
    const canvas = canvasRef.current;
    const card = document.getElementById(`frame-${id}`);
    if (!canvas || !card || !canvas.contains(card)) return;
    const box = card.getBoundingClientRect();
    canvas.scrollLeft += box.left + (box.width - canvas.clientWidth) / 2 - canvas.getBoundingClientRect().left;
  };

  const itemsById = new Map(items.map(item => [item.id, item]));
  const jumpItems = computedFrames.stripItems.flatMap(({ id }) => {
    const item = itemsById.get(id);
    return item ? [item] : [];
  });
  const presets = paneState?.presets ?? [];
  const cols = items.length <= 4 ? items.length : Math.ceil(items.length / 2);
  const rows = Math.ceil(items.length / Math.max(1, cols));
  const dockStyle: React.CSSProperties & { '--console-dock-offset': string } = {
    '--console-dock-offset': `${consoleOpen ? paneGrid.consoleDockHeight : paneGrid.consoleBarHeight}px`,
  };

  const shell = (
    <TooltipProvider delayDuration={180} skipDelayDuration={120}>
      <TopBar
        mode={mode}
        urlValue={urlInput}
        notice={notice}
        syncActions={paneState?.settings.syncActions ?? defaultAppSettings.syncActions}
        syncReady={paneState?.settings.syncActions !== undefined}
        themePreference={themePreference}
        optionsOpen={optionsOpen}
        urlInputRef={urlInputRef}
        onModeChange={nextMode => {
          if (optionsOpen) setOptions(false);
          void command('layout', nextMode);
        }}
        onUrlChange={setUrlInput}
        onOpenUrl={() => void command('open', urlInput)}
        onRefresh={() => void command('refresh')}
        onSyncToggle={(kind, enabled) => void command('sync-toggle', kind, enabled)}
        onCycleTheme={() => {
          const next = themeOrder[(themeOrder.indexOf(themePreference) + 1) % themeOrder.length];
          void command('theme', next);
        }}
        onToggleOptions={() => setOptions(!optionsOpen)}
      />

      <PresetTray
        presets={presets}
        selectedPresetId={selectedPresetId}
        presetOpen={presetOpen}
        responsiveEnabled={mode === 'responsive'}
        itemCount={items.length}
        capturingAll={capturingAll}
        onCaptureAll={async () => {
          setCapturingAll(true);
          try {
            await command('capture-all');
          } finally {
            setCapturingAll(false);
          }
        }}
        chromium={paneState?.chromium ?? ''}
        fitMode={fitMode}
        onSelectPreset={setSelectedPresetId}
        onOpenChange={open => {
          setPresetOpen(open);
          presetOpenRef.current = open;
        }}
        onAddDevice={() => void command('device-add', selectedPresetId, false)}
        onAddPair={() => void command('device-add', selectedPresetId, true)}
        onQuickAdd={(id, asPair) => {
          setSelectedPresetId(id);
          void command('device-add', id, asPair);
        }}
        onFitAll={() => {
          setFitMode('fit-all');
          setScales(new Map());
          if (canvasRef.current) canvasRef.current.scrollLeft = 0;
        }}
        onFitHeight={() => {
          setFitMode('fit-height');
          setScales(new Map());
        }}
        onApplyAllScale={applyAllScale}
        onResetAllScales={() => {
          setFitMode('manual');
          setScales(new Map());
        }}
      />

      <div
        ref={canvasRef}
        id="canvas"
        role="region"
        aria-label="미리보기 작업 공간"
        tabIndex={0}
        data-grid={settings.showGrid ? 'on' : 'off'}
        className={[
          mode === 'responsive' ? 'responsive' : '',
          resizing ? 'dragging' : '',
          dragPreview ? 'reordering' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onScroll={syncFrames}
      >
        {jumpHeight > 0 && <FrameJumpNav items={jumpItems} onJump={jumpToFrame} />}
        <section
          ref={panesRef}
          id="panes"
          aria-label="화면별 도구"
          data-cols={cols}
          data-rows={rows}
          style={
            mode === 'responsive'
              ? {
                  width: Math.max(Math.max(0, canvasSize.width - 40), computedFrames.strip.totalWidth),
                  height: Math.max(Math.max(0, canvasSize.height - jumpHeight - 24), computedFrames.strip.maxHeight),
                }
              : undefined
          }
        >
          {items.map((item, i) => {
            const frame = computedFrames.frames[i] ?? { width: MIN_FRAME_WIDTH, height: 240, scale: 1 };
            const placement = computedFrames.placementById.get(item.id);
            return (
              <PaneCard
                key={item.id}
                index={i}
                total={items.length}
                mode={mode}
                item={item}
                previewWidth={frame.width}
                previewHeight={frame.height}
                scale={frame.scale}
                x={placement?.x ?? 0}
                isDragging={dragPreview?.id === item.id}
                onCommand={(action, idx) => void command(action, idx)}
                onPageSchemeChange={(id, scheme) => void command('frame-scheme', id, scheme)}
                onEditUserAgent={setUserAgentPaneId}
                onProfileChange={(idx, profile) => void command('profile', idx, profile)}
                onMoveDelta={(idx, delta) => {
                  const target = items[idx + delta];
                  if (target) void command('frame-move', items[idx].id, target.id);
                }}
                onStartResize={startResize}
                onStepResize={stepResize}
                onResetScale={resetScale}
                onZoomStep={zoomStep}
                onFitWindow={fitWindowSingle}
                onActualSize={actualSizeSingle}
                onStartDrag={startStripDrag}
              />
            );
          })}
          {mode === 'responsive' && <div ref={placeholderRef} className="grid-placeholder" hidden />}
        </section>
      </div>

      {userAgentIndex >= 0 && (
        <UserAgentDialog
          key={items[userAgentIndex].id}
          item={items[userAgentIndex]}
          frameLabel={consolePaneLabel(mode, userAgentIndex, items[userAgentIndex])}
          chromium={paneState?.chromium ?? ''}
          onApply={userAgent => {
            void command('frame-user-agent', items[userAgentIndex].id, userAgent);
            closeUserAgent();
          }}
          onClose={closeUserAgent}
        />
      )}

      <OptionsPage
        open={optionsOpen}
        mode={mode}
        itemCount={items.length}
        chromium={paneState?.chromium ?? ''}
        settings={settings}
        presets={presets}
        feedback={optionsFeedback}
        onClose={() => {
          setOptions(false);
          document.getElementById('options-toggle')?.focus();
        }}
        onCommand={command}
        onThemeChange={theme => void command('theme', theme)}
        onResetScales={() => {
          setFitMode('manual');
          setScales(new Map());
          showOptionsFeedback('모든 프레임 배율을 기본값으로 되돌렸어요.');
        }}
        onResetAll={() => {
          setFitMode('manual');
          setScales(new Map());
          void command('settings-reset').then(() => showOptionsFeedback('모든 설정을 초기 상태로 되돌렸어요.'));
        }}
        onFeedback={showOptionsFeedback}
      />

      <ConsolePanel
        open={consoleOpen}
        feed={consoleFeed}
        mode={mode}
        panes={items}
        onToggle={() => setConsoleDock(!consoleOpen)}
        onInspect={id => void command('console-inspect', id)}
        onClear={() => void command('console-clear')}
      />
    </TooltipProvider>
  );
  return <div style={dockStyle}>{shell}</div>;
}
