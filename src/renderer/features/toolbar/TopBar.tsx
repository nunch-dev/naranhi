import {
  ArrowRight,
  ArrowUpDown,
  Columns2,
  Globe,
  Monitor,
  MonitorSmartphone,
  Moon,
  MousePointer2,
  RefreshCw,
  Route,
  Settings,
  Sun,
  TextCursorInput,
} from 'lucide-react';
import * as React from 'react';
import type { SyncActions, SyncKind, ThemePreference } from '../../../shared/ipc.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Input } from '../../ui/input.tsx';
import { StudioTooltip } from '../../ui/tooltip.tsx';

const themeTooltips: Record<ThemePreference, string> = {
  system: '테마: 시스템 · 클릭하여 라이트로 전환',
  light: '테마: 라이트 · 클릭하여 다크로 전환',
  dark: '테마: 다크 · 클릭하여 시스템으로 전환',
};

const syncControls = {
  scroll: { label: '스크롤 동기화', Icon: ArrowUpDown },
  click: { label: '클릭 동기화', Icon: MousePointer2 },
  input: { label: '입력 동기화', Icon: TextCursorInput },
  navigation: { label: '페이지 이동 동기화', Icon: Route },
} satisfies Record<SyncKind, { label: string; Icon: typeof ArrowUpDown }>;
const syncKinds = Object.keys(syncControls) as SyncKind[];

export function TopBar({
  mode,
  urlValue,
  notice,
  syncActions,
  syncReady,
  themePreference,
  optionsOpen,
  urlInputRef,
  onModeChange,
  onUrlChange,
  onOpenUrl,
  onRefresh,
  onSyncToggle,
  onCycleTheme,
  onToggleOptions,
}: {
  mode: 'responsive' | 'sessions';
  urlValue: string;
  notice: string;
  syncActions: SyncActions;
  syncReady: boolean;
  themePreference: ThemePreference;
  optionsOpen: boolean;
  urlInputRef: React.RefObject<HTMLInputElement | null>;
  onModeChange: (nextMode: 'responsive' | 'sessions') => void;
  onUrlChange: (value: string) => void;
  onOpenUrl: () => void;
  onRefresh: () => void;
  onSyncToggle: (kind: SyncKind, enabled: boolean) => void;
  onCycleTheme: () => void;
  onToggleOptions: () => void;
}) {
  const themeTip = themeTooltips[themePreference];

  return (
    <header className="studio-topbar flex items-center justify-between gap-3 px-3.5">
      <div className="topbar-start flex min-w-0 shrink-0 items-center gap-3">
        <div className="identity flex items-center gap-2 text-sm tracking-tight whitespace-nowrap text-foreground">
          <svg
            className="size-[18px] shrink-0 fill-none"
            viewBox="0 0 24 24"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4.5 5v12.5a1.5 1.5 0 0 0 1.5 1.5h4.5" className="stroke-foreground" />
            <path d="M13.5 5v12.5a1.5 1.5 0 0 0 1.5 1.5h4.5" className="stroke-brand-ink" />
          </svg>
          <strong className="font-semibold">나란히</strong>
        </div>

        <nav
          className="mode-switch flex items-center gap-0.5 rounded-[10px] border border-border bg-secondary p-[3px]"
          aria-label="보기 방식"
        >
          <StudioTooltip label="여러 기기 화면 크기로 동시 미리보기" side="bottom">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-mode="responsive"
              aria-pressed={mode === 'responsive'}
              onClick={() => onModeChange('responsive')}
              className={
                mode === 'responsive'
                  ? 'h-7 rounded-[7px] bg-card px-2.5 text-[13px] font-semibold text-foreground shadow-xs hover:bg-card'
                  : 'h-7 rounded-[7px] px-2.5 text-[13px] text-muted-foreground hover:text-foreground'
              }
            >
              <MonitorSmartphone
                className={mode === 'responsive' ? 'size-4 text-brand-ink' : 'size-4'}
                aria-hidden="true"
              />
              <span>반응형 보기</span>
            </Button>
          </StudioTooltip>
          <StudioTooltip label="서로 다른 로그인 프로필로 나란히 비교" side="bottom">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-mode="sessions"
              aria-pressed={mode === 'sessions'}
              onClick={() => onModeChange('sessions')}
              className={
                mode === 'sessions'
                  ? 'h-7 rounded-[7px] bg-card px-2.5 text-[13px] font-semibold text-foreground shadow-xs hover:bg-card'
                  : 'h-7 rounded-[7px] px-2.5 text-[13px] text-muted-foreground hover:text-foreground'
              }
            >
              <Columns2
                className={mode === 'sessions' ? 'size-4 text-brand-ink' : 'size-4'}
                aria-hidden="true"
              />
              <span>계정 비교</span>
            </Button>
          </StudioTooltip>
        </nav>
      </div>

      <form
        id="address"
        className="mx-auto flex max-w-[680px] min-w-[220px] flex-1 items-center gap-1.5"
        onSubmit={e => {
          e.preventDefault();
          onOpenUrl();
        }}
      >
        <StudioTooltip label="모든 화면 새로고침" side="bottom">
          <Button
            type="button"
            variant="outline"
            size="icon"
            id="refresh"
            aria-label="모든 화면 새로고침"
            onClick={onRefresh}
            className="text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
          </Button>
        </StudioTooltip>

        <label
          htmlFor="url"
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[9px] border border-border bg-secondary px-2.5 text-muted-foreground transition-colors focus-within:border-ring focus-within:bg-card focus-within:ring-2 focus-within:ring-ring/30"
        >
          <Globe className="size-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">주소</span>
          <Input
            ref={urlInputRef}
            id="url"
            type="text"
            maxLength={4096}
            autoComplete="off"
            spellCheck={false}
            placeholder="웹 주소 입력 · localhost:3000"
            value={urlValue}
            onChange={e => onUrlChange(e.target.value)}
            className="h-full border-0 bg-transparent px-0 py-0 text-sm shadow-none focus-visible:ring-0"
          />
        </label>

        {notice && (
          <Badge
            id="notice"
            role="alert"
            variant="destructive"
            className="max-w-[34%] truncate rounded-md px-2 py-1"
          >
            {notice}
          </Badge>
        )}

        <StudioTooltip label="입력한 주소를 모든 화면에서 열기" side="bottom">
          <Button
            type="submit"
            variant="default"
            size="icon"
            id="address-submit"
            aria-label="모든 화면에서 열기"
          >
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </StudioTooltip>
      </form>

      <div className="topbar-end flex shrink-0 items-center gap-1.5">
        {mode === 'responsive' && (
          <div
            role="group"
            aria-label="동작 동기화"
            className="mr-2 inline-flex shrink-0 items-center gap-px rounded-lg border border-border bg-secondary p-0.5"
          >
            {syncKinds.map(kind => {
              const { label, Icon } = syncControls[kind];
              const pressed = syncActions[kind];
              return (
                <StudioTooltip
                  key={kind}
                  label={`${label} · ${pressed ? '켜짐' : '꺼짐'}`}
                  side="bottom"
                  avoidCollisions
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-sync-kind={kind}
                    aria-label={label}
                    aria-pressed={pressed}
                    disabled={!syncReady}
                    onClick={() => onSyncToggle(kind, !pressed)}
                    className={`relative size-7 rounded-[5px] ${pressed ? 'bg-brand-soft text-brand-ink hover:bg-brand-soft hover:text-brand-ink' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {pressed && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-2 bottom-px h-0.5 rounded-full bg-current"
                      />
                    )}
                  </Button>
                </StudioTooltip>
              );
            })}
          </div>
        )}

        <StudioTooltip label={themeTip} side="bottom">
          <Button
            type="button"
            variant="outline"
            size="icon"
            id="theme-toggle"
            aria-label={themeTip}
            onClick={onCycleTheme}
            className="text-muted-foreground hover:text-foreground"
          >
            {themePreference === 'system' && <Monitor className="size-4" aria-hidden="true" />}
            {themePreference === 'light' && <Sun className="size-4" aria-hidden="true" />}
            {themePreference === 'dark' && <Moon className="size-4" aria-hidden="true" />}
          </Button>
        </StudioTooltip>

        <StudioTooltip label={optionsOpen ? '설정 닫기 (Esc)' : '설정 열기 (⌘,)'} side="bottom">
          <Button
            type="button"
            variant={optionsOpen ? 'accentSoft' : 'outline'}
            size="icon"
            id="options-toggle"
            aria-label={optionsOpen ? '설정 닫기 (Esc)' : '설정 열기 (⌘,)'}
            aria-pressed={optionsOpen}
            aria-controls="options-page"
            onClick={onToggleOptions}
            className={
              optionsOpen ? 'border border-brand' : 'text-muted-foreground hover:text-foreground'
            }
          >
            <Settings className="size-4" aria-hidden="true" />
          </Button>
        </StudioTooltip>
      </div>
    </header>
  );
}
