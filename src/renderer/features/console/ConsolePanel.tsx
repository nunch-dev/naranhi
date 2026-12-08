import { Ban, ChevronDown, CircleX, Search, TriangleAlert } from 'lucide-react';
import * as React from 'react';
import type { ConsoleEntry, Mode, PaneItem } from '../../../shared/ipc.ts';
import { consolePaneLabel } from '../../../shared/pane-label.ts';
import { Button } from '../../ui/button.tsx';

const levelLabels = {
  error: '오류',
  warning: '경고',
  info: '정보',
  debug: '디버그',
} as const satisfies Record<ConsoleEntry['level'], string>;

type ConsoleFeed =
  | { readonly status: 'loading' | 'failed' }
  | {
      readonly status: 'ready';
      readonly entries: readonly ConsoleEntry[];
      readonly errorCount: number;
    };

function isConsoleEntry(value: unknown): value is ConsoleEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'number' &&
    'paneId' in value &&
    typeof value.paneId === 'string' &&
    'label' in value &&
    typeof value.label === 'string' &&
    'level' in value &&
    typeof value.level === 'string' &&
    Object.hasOwn(levelLabels, value.level) &&
    'message' in value &&
    typeof value.message === 'string'
  );
}

export function useConsoleFeed(): ConsoleFeed {
  const [feed, setFeed] = React.useState<ConsoleFeed>({ status: 'loading' });
  React.useEffect(() => {
    let active = true;
    let receivedPush = false;
    const update = (entries: ConsoleEntry[]) => {
      setFeed({
        status: 'ready',
        entries: entries.toSorted((a, b) => b.id - a.id),
        errorCount: entries.reduce((count, entry) => count + Number(entry.level === 'error'), 0),
      });
    };
    const unsubscribe = window.pane.onConsole(entries => {
      if (!active) return;
      receivedPush = true;
      update(entries);
    });
    void (async () => {
      try {
        const snapshot = await window.pane.command('console-snapshot');
        // 초기화(clear)를 포함한 모든 푸시 이벤트는 초기 응답보다 우선합니다.
        if (!active || receivedPush) return;
        if (Array.isArray(snapshot) && snapshot.every(isConsoleEntry)) update(snapshot);
        else setFeed({ status: 'failed' });
      } catch {
        if (active && !receivedPush) setFeed({ status: 'failed' });
      }
    })();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return feed;
}

type ConsolePanelProps = {
  readonly open: boolean;
  readonly feed: ConsoleFeed;
  readonly mode: Mode;
  readonly panes: readonly PaneItem[];
  readonly onToggle: () => void;
  readonly onInspect: (id: number) => void;
  readonly onClear: () => void;
};

export function ConsolePanel({
  open,
  feed,
  mode,
  panes,
  onToggle,
  onInspect,
  onClear,
}: ConsolePanelProps) {
  const [frame, setFrame] = React.useState('all');
  const [level, setLevel] = React.useState('all');
  const [search, setSearch] = React.useState('');
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const frameRef = React.useRef<HTMLSelectElement>(null);

  const entries = feed.status === 'ready' ? feed.entries : [];
  const errorCount = feed.status === 'ready' ? feed.errorCount : 0;
  const activeFrame = panes.some(pane => pane.id === frame) ? frame : 'all';
  const query = search.trim().toLowerCase();
  const visibleEntries = open
    ? entries.filter(
        entry =>
          (activeFrame === 'all' || entry.paneId === activeFrame) &&
          (level === 'all' || entry.level === level) &&
          (!query ||
            entry.message.toLowerCase().includes(query) ||
            entry.label.toLowerCase().includes(query)),
      )
    : [];
  const emptyMessage =
    feed.status === 'loading'
      ? '콘솔 로그를 불러오는 중입니다.'
      : feed.status === 'failed'
        ? '콘솔 로그를 불러오지 못했어요.'
        : entries.length
          ? '선택한 필터에 맞는 로그가 없어요.'
          : '아직 기록된 로그가 없어요.';

  return (
    <section
      id="console-panel"
      aria-labelledby="console-title"
      onKeyDown={event => {
        if (
          open &&
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          event.stopPropagation();
          toggleRef.current?.focus({ preventScroll: true });
          onToggle();
        }
      }}
    >
      <header className="console-header">
        <h2>
          <Button
            ref={toggleRef}
            type="button"
            id="console-toggle"
            variant="ghost"
            size="xs"
            aria-expanded={open}
            aria-controls="console-body"
            onClick={onToggle}
          >
            <ChevronDown className="size-3.5" aria-hidden="true" />
            <span id="console-title">통합 콘솔</span>
          </Button>
        </h2>
        <span id="console-error-count" data-has-errors={errorCount > 0}>
          <CircleX className="size-3.5" aria-hidden="true" />
          오류 {errorCount}
        </span>
      </header>
      <div id="console-body" hidden={!open}>
        {open && (
          <>
            <div className="console-toolbar" role="group" aria-label="콘솔 필터 및 작업">
              <Button
                type="button"
                id="console-clear"
                variant="ghost"
                size="icon-xs"
                aria-label="로그 지우기"
                title="로그 지우기"
                disabled={entries.length === 0}
                onClick={() => {
                  frameRef.current?.focus({ preventScroll: true });
                  onClear();
                }}
              >
                <Ban className="size-3.5" aria-hidden="true" />
              </Button>
              <label className="sr-only" htmlFor="console-frame">
                프레임
              </label>
              <select
                ref={frameRef}
                id="console-frame"
                value={activeFrame}
                onChange={event => setFrame(event.target.value)}
              >
                <option value="all">모든 프레임</option>
                {panes.map((pane, index) => (
                  <option key={pane.id} value={pane.id}>
                    {consolePaneLabel(mode, index, pane)}
                  </option>
                ))}
              </select>
              <label className="console-search">
                <Search className="size-3.5" aria-hidden="true" />
                <span className="sr-only">로그 검색</span>
                <input
                  id="console-search"
                  type="search"
                  placeholder="로그 검색"
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
              </label>
              <label className="sr-only" htmlFor="console-level">
                수준
              </label>
              <select
                id="console-level"
                value={level}
                onChange={event => setLevel(event.target.value)}
              >
                <option value="all">모든 수준</option>
                {Object.entries(levelLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="console-scroll" role="group" aria-label="로그 목록" tabIndex={0}>
              {visibleEntries.length === 0 ? (
                <p className="console-empty" role="status">
                  {emptyMessage}
                </p>
              ) : (
                <ul aria-label="콘솔 로그">
                  {visibleEntries.map(entry => (
                    <li
                      className="console-row"
                      data-level={entry.level}
                      data-console-id={entry.id}
                      key={entry.id}
                    >
                      <span className="console-level">
                        <span className="sr-only">{levelLabels[entry.level]}</span>
                        {entry.level === 'error' ? (
                          <CircleX aria-hidden="true" />
                        ) : entry.level === 'warning' ? (
                          <TriangleAlert aria-hidden="true" />
                        ) : (
                          <span aria-hidden="true">{entry.level === 'info' ? '›' : '·'}</span>
                        )}
                      </span>
                      <span className="console-message">{entry.message}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="console-source"
                        aria-label={`${entry.label} 개발자 도구를 별도 창에서 열기`}
                        title={`${entry.label} 개발자 도구를 별도 창에서 열기`}
                        onClick={() => onInspect(entry.id)}
                      >
                        <span>{entry.label}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
