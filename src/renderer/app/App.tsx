import * as React from 'react';
import { initialDevices } from '../../shared/devices.ts';
import {
  defaultFrameScale,
  fitFrame,
  fitWindowScale,
  MIN_FRAME_WIDTH,
  stepFrameScale,
} from '../../shared/frames.ts';
import type { FrameSize } from '../../shared/frames.ts';
import type { AppSettings, PaneItem, PaneState, ThemePreference } from '../../shared/ipc.ts';
import { paneGrid } from '../../shared/model.ts';
import { consolePaneLabel } from '../../shared/pane-label.ts';
import {
  frameCapacity,
  frameScaleMultiplier,
  layoutFrames,
} from '../features/canvas/frame-layout.ts';
import type { FitMode } from '../features/canvas/frame-layout.ts';
import { FRAME_JUMP_HEIGHT, FrameJumpNav } from '../features/canvas/FrameJumpNav.tsx';
import { PaneCard } from '../features/canvas/PaneCard.tsx';
import { useFrameGestures } from '../features/canvas/useFrameGestures.ts';
import { UserAgentDialog } from '../features/canvas/UserAgentDialog.tsx';
import { ConsolePanel, useConsoleFeed } from '../features/console/ConsolePanel.tsx';
import { OptionsPage } from '../features/options/OptionsPage.tsx';
import { PresetTray } from '../features/presets/PresetTray.tsx';
import { TopBar } from '../features/toolbar/TopBar.tsx';
import { TooltipProvider } from '../ui/tooltip.tsx';
import { getInitialPaneState, subscribeOpenOptions, subscribePaneState } from './usePaneBridge.ts';

const themeOrder: readonly ThemePreference[] = ['system', 'light', 'dark'];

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

export function App() {
  const [paneState, setPaneState] = React.useState<PaneState | null>(() => getInitialPaneState());
  const [urlInput, setUrlInput] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [selectedPresetId, setSelectedPresetId] = React.useState('');
  const [presetOpen, setPresetOpen] = React.useState(false);
  const [capturingAll, setCapturingAll] = React.useState(false);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const [consoleOpen, setConsoleOpen] = React.useState(false);
  const [userAgentPaneId, setUserAgentPaneId] = React.useState<string | null>(null);
  const userAgentIndex = userAgentPaneId
    ? (paneState?.items ?? []).findIndex(item => item.id === userAgentPaneId)
    : -1;
  const overlayOpen = optionsOpen || presetOpen || userAgentIndex >= 0;
  const consoleFeed = useConsoleFeed();
  const [optionsFeedback, setOptionsFeedback] = React.useState('');
  const [systemLight, setSystemLight] = React.useState(
    () => window.matchMedia('(prefers-color-scheme: light)').matches,
  );
  const [scales, setScales] = React.useState<Map<string, number>>(() => new Map());
  const [fitMode, setFitMode] = React.useState<FitMode>('manual');
  const [canvasSize, setCanvasSize] = React.useState({ width: 1200, height: 680 });

  const canvasRef = React.useRef<HTMLDivElement>(null);
  const panesRef = React.useRef<HTMLElement>(null);
  const urlInputRef = React.useRef<HTMLInputElement>(null);
  const feedbackTimerRef = React.useRef<number | undefined>(undefined);
  const sceneScheduledRef = React.useRef(false);
  const gestureActiveRef = React.useRef<() => boolean>(() => false);
  const previousModeRef = React.useRef<'responsive' | 'sessions' | undefined>(undefined);
  const previousUrlRef = React.useRef('');
  const previousActionAddressRef = React.useRef<string | undefined>(undefined);
  const optionsOpenRef = React.useRef(false);
  const presetOpenRef = React.useRef(false);
  const modeRef = React.useRef<'responsive' | 'sessions'>('responsive');

  const settings = paneState?.settings ?? defaultAppSettings;
  const mode = paneState?.mode ?? 'responsive';
  const items = paneState?.items ?? [];
  const jumpHeight = mode === 'responsive' && items.length > 0 ? FRAME_JUMP_HEIGHT : 0;
  const themePreference = settings.theme;
  const resolvedTheme =
    themePreference === 'system' ? (systemLight ? 'light' : 'dark') : themePreference;

  React.useEffect(() => {
    optionsOpenRef.current = optionsOpen;
    presetOpenRef.current = presetOpen;
    modeRef.current = mode;
  }, [optionsOpen, presetOpen, mode]);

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
        const msg = (error instanceof Error ? error.message : '요청을 완료하지 못했어요.').replace(
          /^.*?Error: /,
          '',
        );
        if (optionsOpenRef.current) showOptionsFeedback(msg, true);
        else setNotice(msg);
        return undefined;
      }
    },
    [showOptionsFeedback],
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
          viewport: {
            x: area.x,
            y: area.y,
            width: canvas.clientWidth,
            height: canvas.clientHeight,
          },
          frames,
          dragging: gestureActiveRef.current() || presetOpenRef.current || optionsOpenRef.current,
        })
        .catch(() => {});
    });
  }, []);

  const capacity = React.useMemo(
    () => frameCapacity(canvasSize, jumpHeight),
    [canvasSize, jumpHeight],
  );

  const resizeScale = React.useCallback(
    (id: string, scale: number) => {
      setScales(prev => new Map(prev).set(id, scale));
    },
    [setScales],
  );
  const moveFrame = React.useCallback(
    (id: string, targetId: string) => command('frame-move', id, targetId),
    [command],
  );
  const {
    placeholderRef,
    resizing,
    dragPreview,
    optimisticOrderIds,
    isDragging,
    settleMove,
    restoreDraggedCard,
    startResize,
    startStripDrag,
  } = useFrameGestures({
    canvasRef,
    panesRef,
    responsive: mode === 'responsive',
    capacity,
    syncFrames,
    onResizeScale: resizeScale,
    moveFrame,
  });

  React.useEffect(() => {
    gestureActiveRef.current = isDragging;
  }, [isDragging]);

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
        (previousActionAddressRef.current !== next.actionAddress ||
          previousModeRef.current !== next.mode) &&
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
          : (next.presets.find(p => p.id === initialDevices[0]?.id)?.id ??
            next.presets[0]?.id ??
            ''),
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

      settleMove(next);
    };
    return subscribePaneState(handleState);
  }, [settleMove]);

  const setOptions = React.useCallback((open: boolean) => {
    setOptionsOpen(open);
    optionsOpenRef.current = open;
    if (open) {
      setPresetOpen(false);
      presetOpenRef.current = false;
    }
  }, []);

  React.useLayoutEffect(() => {
    void window.pane.command('overlay', overlayOpen).catch(() => {});
    syncFrames();
  }, [overlayOpen, syncFrames]);

  React.useLayoutEffect(() => {
    void window.pane.command('console-dock', consoleOpen).catch(() => {});
  }, [consoleOpen]);

  const closeUserAgent = () => {
    if (!userAgentPaneId) return;
    setUserAgentPaneId(null);
    document
      .querySelector<HTMLElement>(
        `[data-pane="${CSS.escape(userAgentPaneId)}"] [data-action="user-agent"]`,
      )
      ?.focus();
  };

  const setConsoleDock = (open: boolean) => {
    setConsoleOpen(open);
    if (!open) document.getElementById('console-toggle')?.focus();
  };

  React.useEffect(() => {
    return subscribeOpenOptions(() => setOptions(!optionsOpenRef.current));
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
      if (paneState?.mode !== 'responsive' || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY))
        return;
      const nav =
        e.target instanceof Element ? e.target.closest<HTMLElement>('.frame-jump-nav') : null;
      const scroller = nav ? nav.querySelector<HTMLElement>('.frame-jump-chips') : canvas;
      if (!scroller || (nav && scroller.scrollWidth <= scroller.clientWidth)) return;
      e.preventDefault();
      const distance =
        e.deltaMode === 1
          ? e.deltaY * 18
          : e.deltaMode === 2
            ? e.deltaY * scroller.clientWidth
            : e.deltaY;
      scroller.scrollLeft += distance;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [paneState?.mode]);

  const scaleMultiplier = frameScaleMultiplier(settings.scalePreset);

  const computedFrames = React.useMemo(
    () =>
      layoutFrames({
        items: paneState?.items ?? [],
        capacity,
        scales,
        scaleMultiplier,
        fitMode,
        optimisticOrderIds,
        dragPreview,
      }),
    [paneState?.items, capacity, scales, scaleMultiplier, fitMode, optimisticOrderIds, dragPreview],
  );

  React.useLayoutEffect(() => {
    if (computedFrames && paneState?.mode !== undefined && consoleOpen !== undefined) {
      restoreDraggedCard();
      syncFrames();
    }
  }, [computedFrames, paneState?.mode, consoleOpen, restoreDraggedCard, syncFrames]);

  const displayedScale = (id: string, screen: FrameSize) => {
    const idx = paneState?.items.findIndex(i => i.id === id) ?? -1;
    return (
      (idx >= 0 ? computedFrames.frames[idx]?.scale : undefined) ??
      fitFrame(screen, capacity, scales.get(id) ?? defaultFrameScale(screen) * scaleMultiplier)
        .scale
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

  const resizeFromDisplayedScale = (
    item: PaneItem,
    screen: FrameSize,
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    startResize(item.id, screen, e, () => {
      const startScale = displayedScale(item.id, screen);
      if (fitMode !== 'manual') snapshotManualScales(item.id, startScale);
      return startScale;
    });
  };

  const stepResize = (
    item: PaneItem,
    screen: FrameSize,
    e: React.KeyboardEvent<HTMLButtonElement>,
  ) => {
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

  const jumpToFrame = (id: string) => {
    const canvas = canvasRef.current;
    const card = document.getElementById(`frame-${id}`);
    if (!canvas || !card || !canvas.contains(card)) return;
    const box = card.getBoundingClientRect();
    canvas.scrollLeft +=
      box.left + (box.width - canvas.clientWidth) / 2 - canvas.getBoundingClientRect().left;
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
        onCaptureAll={() => {
          void (async () => {
            setCapturingAll(true);
            try {
              await command('capture-all');
            } finally {
              setCapturingAll(false);
            }
          })();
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
                  width: Math.max(
                    Math.max(0, canvasSize.width - 40),
                    computedFrames.strip.totalWidth,
                  ),
                  height: Math.max(
                    Math.max(0, canvasSize.height - jumpHeight - 24),
                    computedFrames.strip.maxHeight,
                  ),
                }
              : undefined
          }
        >
          {items.map((item, i) => {
            const frame = computedFrames.frames[i] ?? {
              width: MIN_FRAME_WIDTH,
              height: 240,
              scale: 1,
            };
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
                onStartResize={resizeFromDisplayedScale}
                onStepResize={stepResize}
                onResetScale={resetScale}
                onZoomStep={zoomStep}
                onFitWindow={fitWindowSingle}
                onActualSize={actualSizeSingle}
                onStartDrag={(id, e) => startStripDrag(id, e, computedFrames)}
              />
            );
          })}
          {mode === 'responsive' && (
            <div ref={placeholderRef} className="grid-placeholder" hidden />
          )}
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
          void command('settings-reset').then(() =>
            showOptionsFeedback('모든 설정을 초기 상태로 되돌렸어요.'),
          );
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
