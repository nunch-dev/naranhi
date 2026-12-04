import * as React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Info,
  LayoutGrid,
  Monitor,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
  UnfoldHorizontal,
  X,
} from 'lucide-react';
import type { AppSettings, DeviceChoice, Preset, ScalePreset, ThemePreference } from '../types.ts';
import { sizeText } from './DeviceMock.tsx';
import { Button } from './ui/button.tsx';
import { Input } from './ui/input.tsx';
import { Badge } from './ui/badge.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.tsx';
import { Switch } from './ui/switch.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs.tsx';
import { Separator } from './ui/separator.tsx';
import { StudioTooltip } from './ui/tooltip.tsx';

export function OptionsPage({
  open,
  mode,
  itemCount,
  maxPanes,
  chromium,
  settings,
  presets,
  feedback,
  onClose,
  onCommand,
  onThemeChange,
  onResetScales,
  onResetAll,
  onFeedback,
}: {
  open: boolean;
  mode: 'responsive' | 'sessions';
  itemCount: number;
  maxPanes: number;
  chromium: string;
  settings: AppSettings;
  presets: Preset[];
  feedback: string;
  onClose: () => void;
  onCommand: (action: string, arg?: unknown, extra?: unknown) => Promise<unknown>;
  onThemeChange: (theme: ThemePreference) => void;
  onResetScales: () => void;
  onResetAll: () => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const [tab, setTab] = React.useState('general');
  const [defaultUrlDraft, setDefaultUrlDraft] = React.useState(settings.defaultUrl);
  const [addChoiceId, setAddChoiceId] = React.useState(presets[0]?.id ?? 'small');
  const [foldableOpen, setFoldableOpen] = React.useState(false);
  const customFormRef = React.useRef<HTMLFormElement>(null);
  const cpNameRef = React.useRef<HTMLInputElement>(null);
  const cpMobileRef = React.useRef<HTMLSelectElement>(null);
  const cpWidthRef = React.useRef<HTMLInputElement>(null);
  const cpHeightRef = React.useRef<HTMLInputElement>(null);
  const cpDprRef = React.useRef<HTMLInputElement>(null);
  const cpOpenWRef = React.useRef<HTMLInputElement>(null);
  const cpOpenHRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setDefaultUrlDraft(settings.defaultUrl);
  }, [settings.defaultUrl]);

  React.useEffect(() => {
    if (presets.length && !presets.some(p => p.id === addChoiceId)) {
      setAddChoiceId(presets[0].id);
    }
  }, [presets, addChoiceId]);

  const handleCustomPresetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onCommand('preset-add', {
      name: cpNameRef.current?.value ?? '',
      mobile: (cpMobileRef.current?.value ?? 'true') === 'true',
      width: Number(cpWidthRef.current?.value ?? 412),
      height: Number(cpHeightRef.current?.value ?? 915),
      dpr: Number(cpDprRef.current?.value ?? 2),
      openWidth: foldableOpen ? Number(cpOpenWRef.current?.value) : undefined,
      openHeight: foldableOpen ? Number(cpOpenHRef.current?.value) : undefined,
    });
    if (typeof res === 'string') {
      customFormRef.current?.reset();
      if (cpWidthRef.current) cpWidthRef.current.value = '412';
      if (cpHeightRef.current) cpHeightRef.current.value = '915';
      if (cpDprRef.current) cpDprRef.current.value = '2';
      setFoldableOpen(false);
      onFeedback('사용자 정의 프리셋을 추가했어요.');
    }
  };

  return (
    <section id="options-page" hidden={!open} aria-label="설정" className="px-6 pt-6 pb-12">
      <Tabs
        value={tab}
        onValueChange={setTab}
        orientation="vertical"
        className="mx-auto grid max-w-[960px] grid-cols-[232px_minmax(0,1fr)] items-start gap-5 max-[820px]:grid-cols-1"
      >
        <aside className="sticky top-0 flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3 shadow-[var(--card-shadow)] max-[820px]:static">
          <div className="flex items-center justify-between border-b border-border px-2 pb-2.5">
            <h2 className="text-[15px] font-bold">설정</h2>
            <Badge variant="secondary" className="rounded-md border-input px-1.5 py-0.5 font-mono text-xs text-foreground">
              ⌘,
            </Badge>
          </div>
          <TabsList className="flex h-auto w-full flex-col items-stretch gap-1 border-0 bg-transparent p-0 max-[820px]:flex-row max-[820px]:flex-wrap">
            <TabsTrigger value="general" data-options-tab="general" onClick={() => setTab('general')} className="h-9 px-3 text-sm">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              <span>일반</span>
            </TabsTrigger>
            <TabsTrigger value="appearance" data-options-tab="appearance" onClick={() => setTab('appearance')} className="h-9 px-3 text-sm">
              <Palette className="size-4" aria-hidden="true" />
              <span>화면 및 테마</span>
            </TabsTrigger>
            <TabsTrigger value="defaults" data-options-tab="defaults" onClick={() => setTab('defaults')} className="h-9 px-3 text-sm">
              <LayoutGrid className="size-4" aria-hidden="true" />
              <span>기본 프레임</span>
            </TabsTrigger>
            <TabsTrigger value="presets" data-options-tab="presets" onClick={() => setTab('presets')} className="h-9 px-3 text-sm">
              <Smartphone className="size-4" aria-hidden="true" />
              <span>기기 프리셋</span>
            </TabsTrigger>
            <TabsTrigger value="about" data-options-tab="about" onClick={() => setTab('about')} className="h-9 px-3 text-sm">
              <Info className="size-4" aria-hidden="true" />
              <span>정보 및 초기화</span>
            </TabsTrigger>
          </TabsList>
        </aside>

        <div className="flex min-w-0 flex-col gap-4">
          <header className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-[22px] font-bold tracking-tight">Pane Workbench 설정</h1>
              <p className="mt-1 text-[13.5px] text-muted-foreground">모든 변경 사항은 로컬 설정 파일에 자동 저장됩니다.</p>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              {feedback && (
                <span id="options-feedback" role="status" aria-live="polite" className="max-w-[240px] text-right text-[13px] font-medium text-brand-ink">
                  {feedback}
                </span>
              )}
              <StudioTooltip label="설정 닫기 (Esc)" side="bottom">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  id="options-close"
                  aria-label="설정 닫기"
                  onClick={onClose}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </StudioTooltip>
            </div>
          </header>

          <TabsContent value="general" forceMount hidden={tab !== 'general'} className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>시작 및 동작</CardTitle>
                <CardDescription>앱 실행 시 초기 상태와 반응형 동작 동기화 동작을 설정합니다.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3.5">
                <Separator />
                <div className="flex items-center justify-between gap-4 max-[720px]:flex-col max-[720px]:items-start">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-sm font-semibold">시작 주소 (URL)</strong>
                    <span className="text-[13px] text-muted-foreground">앱을 시작할 때 기본으로 열어둘 주소입니다. 비워두면 빈 작업 공간으로 시작합니다.</span>
                  </div>
                  <form
                    id="option-url-form"
                    className="flex shrink-0 items-center gap-2"
                    onSubmit={e => {
                      e.preventDefault();
                      void onCommand('settings-update', { defaultUrl: defaultUrlDraft }).then(res => {
                        if (res !== undefined) {
                          onFeedback(defaultUrlDraft.trim() ? '시작 주소를 저장했어요.' : '시작 주소를 비웠어요.');
                        }
                      });
                    }}
                  >
                    <Input
                      id="option-default-url"
                      type="text"
                      maxLength={4096}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="예: localhost:3000"
                      value={defaultUrlDraft}
                      onChange={e => setDefaultUrlDraft(e.target.value)}
                      className="w-[230px]"
                    />
                    <Button type="submit" variant="outline" id="option-save-url">
                      저장
                    </Button>
                  </form>
                </div>

                <Separator />
                <div className="flex items-center justify-between gap-4 max-[720px]:flex-col max-[720px]:items-start">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-sm font-semibold">기본 보기 모드</strong>
                    <span className="text-[13px] text-muted-foreground">앱을 처음 켤 때 사용할 기본 작업 공간을 선택합니다.</span>
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-0.5 rounded-[10px] border border-border bg-secondary p-[3px]" role="group" aria-label="기본 보기 모드">
                    {(['responsive', 'sessions'] as const).map(choice => (
                      <Button
                        key={choice}
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-default-mode={choice}
                        aria-pressed={settings.defaultMode === choice}
                        onClick={() =>
                          void onCommand('settings-update', { defaultMode: choice }).then(() =>
                            onFeedback('기본 보기 모드를 저장했어요.')
                          )
                        }
                        className={
                          settings.defaultMode === choice
                            ? 'h-8 rounded-[7px] bg-card px-3 text-[13px] text-foreground font-semibold shadow-xs hover:bg-card'
                            : 'h-8 rounded-[7px] px-3 text-[13px] text-muted-foreground hover:text-foreground'
                        }
                      >
                        {choice === 'responsive' ? '반응형 보기' : '계정 비교'}
                      </Button>
                    ))}
                  </div>
                </div>

                <Separator />
                <div className="flex items-center justify-between gap-4 max-[720px]:flex-col max-[720px]:items-start">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-sm font-semibold">반응형 동작 동기화</strong>
                    <span className="text-[13px] text-muted-foreground">기준 화면의 클릭·입력·스크롤·경로 이동을 다른 기기 화면에 자동 재실행합니다.</span>
                  </div>
                  <Switch
                    id="option-action-sync"
                    aria-label="반응형 동작 동기화"
                    checked={settings.actionSyncEnabled}
                    onCheckedChange={checked =>
                      void onCommand('settings-update', { actionSyncEnabled: checked }).then(() =>
                        onFeedback(checked ? '반응형 동작 동기화를 켰어요.' : '반응형 동작 동기화를 껐어요.')
                      )
                    }
                  />
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="appearance" forceMount hidden={tab !== 'appearance'} className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>화면 및 테마</CardTitle>
                <CardDescription>앱 크롬과 캔버스의 색상 테마, 그리드, 기본 프레임 배율을 조절합니다.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3.5">
                <Separator />
                <div className="flex items-center justify-between gap-4 max-[720px]:flex-col max-[720px]:items-start">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-sm font-semibold">테마 모드</strong>
                    <span className="text-[13px] text-muted-foreground">시스템 설정을 따르거나 라이트·다크 모드를 고정합니다.</span>
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-0.5 rounded-[10px] border border-border bg-secondary p-[3px]" role="group" aria-label="테마 선택">
                    {(
                      [
                        ['system', '시스템', Monitor],
                        ['light', '라이트', Sun],
                        ['dark', '다크', Moon],
                      ] as const
                    ).map(([choice, label, Icon]) => (
                      <Button
                        key={choice}
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-theme-choice={choice}
                        aria-pressed={settings.theme === choice}
                        onClick={() => onThemeChange(choice)}
                        className={
                          settings.theme === choice
                            ? 'h-8 rounded-[7px] bg-card px-3 text-[13px] text-foreground font-semibold shadow-xs hover:bg-card'
                            : 'h-8 rounded-[7px] px-3 text-[13px] text-muted-foreground hover:text-foreground'
                        }
                      >
                        <Icon className={settings.theme === choice ? 'size-3.5 text-brand-ink' : 'size-3.5'} aria-hidden="true" />
                        <span>{label}</span>
                      </Button>
                    ))}
                  </div>
                </div>

                <Separator />
                <div className="flex items-center justify-between gap-4 max-[720px]:flex-col max-[720px]:items-start">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-sm font-semibold">캔버스 도트 그리드</strong>
                    <span className="text-[13px] text-muted-foreground">작업 공간 배경의 격자 점을 표시합니다.</span>
                  </div>
                  <Switch
                    id="option-grid"
                    aria-label="캔버스 도트 그리드 표시"
                    checked={settings.showGrid}
                    onCheckedChange={checked => void onCommand('settings-update', { showGrid: checked })}
                  />
                </div>

                <Separator />
                <div className="flex items-center justify-between gap-4 max-[720px]:flex-col max-[720px]:items-start">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-sm font-semibold">폴더블 접힘 가이드선</strong>
                    <span className="text-[13px] text-muted-foreground">펼친 폴더블 기기 화면 위에 접히는 위치(접힘선·힌지)를 표시합니다.</span>
                  </div>
                  <Switch
                    id="option-fold-guides"
                    aria-label="폴더블 접힘 가이드선"
                    checked={settings.showFoldGuides}
                    onCheckedChange={checked =>
                      void onCommand('settings-update', { showFoldGuides: checked }).then(() =>
                        onFeedback(checked ? '폴더블 접힘 가이드선을 켰어요.' : '폴더블 접힘 가이드선을 껐어요.')
                      )
                    }
                  />
                </div>

                <Separator />
                <div className="flex items-center justify-between gap-4 max-[720px]:flex-col max-[720px]:items-start">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-sm font-semibold">기본 프레임 배율</strong>
                    <span className="text-[13px] text-muted-foreground">새로 열거나 초기화한 기기 프레임의 기본 크기를 선택합니다(최소 폭 360px).</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="inline-flex items-center gap-0.5 rounded-[10px] border border-border bg-secondary p-[3px]" role="group" aria-label="기본 프레임 배율">
                      {(
                        [
                          ['compact', '컴팩트'],
                          ['standard', '기본'],
                          ['large', '크게'],
                        ] as Array<[ScalePreset, string]>
                      ).map(([presetKey, label]) => (
                        <Button
                          key={presetKey}
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-scale-preset={presetKey}
                          aria-pressed={settings.scalePreset === presetKey}
                          onClick={() => void onCommand('settings-update', { scalePreset: presetKey })}
                          className={
                            settings.scalePreset === presetKey
                              ? 'h-8 rounded-[7px] bg-card px-3 text-[13px] text-foreground font-semibold shadow-xs hover:bg-card'
                              : 'h-8 rounded-[7px] px-3 text-[13px] text-muted-foreground hover:text-foreground'
                          }
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                    <Button type="button" variant="outline" id="option-reset-scales" onClick={onResetScales}>
                      배율 초기화
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="defaults" forceMount hidden={tab !== 'defaults'} className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>기본 반응형 프레임 구성</CardTitle>
                <CardDescription>앱을 실행할 때 기본으로 열리는 반응형 기기 조합(1~8개)을 수정합니다.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3.5">
                <Separator />
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-1.5">
                    <select
                      id="default-frame-add-select"
                      aria-label="추가할 기본 기기 선택"
                      value={addChoiceId}
                      onChange={e => setAddChoiceId(e.target.value)}
                      className="h-9 max-w-[230px] rounded-md border border-border bg-secondary px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {presets.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({sizeText(p)})
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      id="default-frame-add-btn"
                      onClick={() => {
                        if (settings.defaultDevices.length >= maxPanes) {
                          onFeedback(`기본 프레임은 최대 ${maxPanes}개까지 설정할 수 있어요.`, true);
                          return;
                        }
                        const next = [...settings.defaultDevices, { id: addChoiceId, posture: 'closed' as const }];
                        void onCommand('defaults-update', next).then(() => onFeedback('기본 프레임에 기기를 추가했어요.'));
                      }}
                    >
                      <Plus className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      <span>추가</span>
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      id="defaults-save-current"
                      onClick={() =>
                        void onCommand('defaults-save-current').then(() =>
                          onFeedback('현재 열린 구성을 기본 프레임으로 저장했어요.')
                        )
                      }
                    >
                      현재 화면 저장
                    </Button>
                    <Button
                      type="button"
                      variant="default"
                      id="defaults-apply"
                      onClick={() =>
                        void onCommand('defaults-apply').then(() => onFeedback('기본 프레임을 작업 공간에 적용했어요.'))
                      }
                    >
                      지금 적용
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      id="defaults-restore"
                      onClick={() => {
                        const initial: DeviceChoice[] = [
                          { id: 'small', posture: 'closed' },
                          { id: 'medium', posture: 'closed' },
                          { id: 'large', posture: 'closed' },
                        ];
                        void onCommand('defaults-update', initial).then(() =>
                          onFeedback('초기 기본 프레임(360·768·1440)으로 복원했어요.')
                        );
                      }}
                    >
                      기본값 복원
                    </Button>
                  </div>
                </div>

                <ul id="default-frames-list" aria-label="기본 프레임 목록" className="flex flex-col gap-1.5">
                  {settings.defaultDevices.map((choice, idx) => {
                    const preset = presets.find(p => p.id === choice.id);
                    if (!preset) return null;
                    const screen = choice.posture === 'open' && preset.open ? preset.open : preset.closed;
                    const dims = `${screen.width}×${screen.height}${preset.open ? (choice.posture === 'open' ? ' · 펼침' : ' · 접힘') : ''}`;
                    return (
                      <li
                        key={`${choice.id}-${idx}`}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <strong className="truncate text-[13.5px] font-semibold">
                            {idx + 1}. {preset.name}
                          </strong>
                          <span className="font-mono text-[12.5px] text-muted-foreground tabular-nums">{dims}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {preset.open && (
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-xs"
                              aria-label={choice.posture === 'open' ? '기본 상태를 접힘으로 변경' : '기본 상태를 펼침으로 변경'}
                              onClick={() => {
                                const next = settings.defaultDevices.map((d, i) =>
                                  i === idx ? { ...d, posture: d.posture === 'open' ? ('closed' as const) : ('open' as const) } : d
                                );
                                void onCommand('defaults-update', next);
                              }}
                            >
                              <UnfoldHorizontal className="size-3.5" aria-hidden="true" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-xs"
                            disabled={idx === 0}
                            aria-label="위로 이동"
                            onClick={() => {
                              const next = [...settings.defaultDevices];
                              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                              void onCommand('defaults-update', next);
                            }}
                          >
                            <ArrowUp className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-xs"
                            disabled={idx === settings.defaultDevices.length - 1}
                            aria-label="아래로 이동"
                            onClick={() => {
                              const next = [...settings.defaultDevices];
                              [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                              void onCommand('defaults-update', next);
                            }}
                          >
                            <ArrowDown className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-xs"
                            disabled={settings.defaultDevices.length <= 1}
                            aria-label="기본 프레임에서 제거"
                            onClick={() => {
                              const next = settings.defaultDevices.filter((_, i) => i !== idx);
                              void onCommand('defaults-update', next);
                            }}
                            className="hover:border-transparent hover:bg-[var(--error-soft)] hover:text-[var(--error)]"
                          >
                            <X className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="presets" forceMount hidden={tab !== 'presets'} className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>사용자 정의 기기 프리셋 추가</CardTitle>
                <CardDescription>자주 테스트하는 커스텀 해상도나 폴더블 기기를 상단 프리셋 목록에 추가합니다.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3.5">
                <Separator />
                <form ref={customFormRef} id="custom-preset-form" className="flex flex-col gap-3" onSubmit={handleCustomPresetSubmit}>
                  <div className="grid grid-cols-3 gap-2.5 max-[720px]:grid-cols-1">
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-muted-foreground">기기 이름</span>
                      <Input ref={cpNameRef} id="cp-name" type="text" maxLength={48} required placeholder="예: Galaxy S25 Ultra" />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-muted-foreground">기기 유형</span>
                      <select
                        ref={cpMobileRef}
                        id="cp-mobile"
                        defaultValue="true"
                        className="h-9 rounded-md border border-border bg-secondary px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="true">모바일 / 태블릿 (터치)</option>
                        <option value="false">데스크톱 / 노트북</option>
                      </select>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-muted-foreground">가로 (CSS px)</span>
                      <Input ref={cpWidthRef} id="cp-width" type="number" min={200} max={3840} required defaultValue="412" />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-muted-foreground">세로 (CSS px)</span>
                      <Input ref={cpHeightRef} id="cp-height" type="number" min={200} max={2400} required defaultValue="915" />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-muted-foreground">배율 (DPR)</span>
                      <Input ref={cpDprRef} id="cp-dpr" type="number" min={1} max={4} step="0.25" defaultValue="2" />
                    </label>
                    <label className="flex h-9 cursor-pointer items-center gap-2 self-end text-[13.5px]">
                      <input
                        id="cp-foldable"
                        type="checkbox"
                        checked={foldableOpen}
                        onChange={e => setFoldableOpen(e.target.checked)}
                        className="size-4 accent-brand"
                      />
                      <span>폴더블 (펼침 크기 포함)</span>
                    </label>
                  </div>

                  <div id="cp-open-fields" hidden={!foldableOpen} className="grid grid-cols-2 gap-2.5 max-[720px]:grid-cols-1">
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-muted-foreground">펼침 가로 (CSS px)</span>
                      <Input ref={cpOpenWRef} id="cp-open-width" type="number" min={200} max={3840} placeholder="예: 840" />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-muted-foreground">펼침 세로 (CSS px)</span>
                      <Input ref={cpOpenHRef} id="cp-open-height" type="number" min={200} max={2400} placeholder="예: 900" />
                    </label>
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" variant="default" id="cp-submit">
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>프리셋 추가</span>
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>등록된 사용자 정의 프리셋</CardTitle>
                <CardDescription>추가한 커스텀 기기 프리셋을 확인하거나 삭제합니다.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul id="custom-presets-list" aria-label="사용자 정의 프리셋 목록" className="flex flex-col gap-1.5">
                  {!settings.customPresets.length ? (
                    <li className="rounded-lg border border-dashed border-border p-3.5 text-center text-[13.5px] text-muted-foreground">
                      추가된 사용자 정의 프리셋이 아직 없습니다.
                    </li>
                  ) : (
                    settings.customPresets.map(preset => (
                      <li
                        key={preset.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <strong className="truncate text-[13.5px] font-semibold">{preset.name}</strong>
                          <span className="font-mono text-[12.5px] text-muted-foreground tabular-nums">
                            {`${sizeText(preset)} · ${preset.closed.dpr}x · ${preset.mobile ? '모바일' : '데스크톱'}`}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-xs"
                          aria-label={`${preset.name} 프리셋 삭제`}
                          onClick={() =>
                            void onCommand('preset-delete', preset.id).then(() =>
                              onFeedback('사용자 정의 프리셋을 삭제했어요.')
                            )
                          }
                          className="hover:border-transparent hover:bg-[var(--error-soft)] hover:text-[var(--error)]"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </li>
                    ))
                  )}
                </ul>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="about" forceMount hidden={tab !== 'about'} className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>작업 공간 정보 및 단축키</CardTitle>
                <CardDescription>현재 실행 중인 브라우저 엔진, 단축키, 프로필 격리 정보입니다.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3.5">
                <Separator />
                <div className="grid grid-cols-3 gap-2.5 max-[720px]:grid-cols-1">
                  <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted px-3 py-2.5">
                    <span className="text-xs text-muted-foreground">브라우저 엔진</span>
                    <strong id="options-engine" className="font-mono text-[13.5px] font-semibold tabular-nums">
                      Chromium {chromium}
                    </strong>
                  </div>
                  <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted px-3 py-2.5">
                    <span className="text-xs text-muted-foreground">현재 작업 공간</span>
                    <strong id="options-summary" className="font-mono text-[13.5px] font-semibold tabular-nums">
                      {mode === 'responsive' ? `반응형 보기 · ${itemCount} / ${maxPanes} 화면` : `계정 비교 · ${itemCount}개 프로필`}
                    </strong>
                  </div>
                  <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted px-3 py-2.5">
                    <span className="text-xs text-muted-foreground">프로필 격리</span>
                    <strong className="font-mono text-[13.5px] font-semibold">공용 / 프로필 A·B / 임시 게스트</strong>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 max-[720px]:grid-cols-1">
                  {[
                    ['설정 열기 / 닫기', '⌘,'],
                    ['설정창 닫기', 'Esc'],
                    ['프레임 좌우 이동 (가로 1줄)', '상단 바 드래그'],
                    ['프레임 크기 초기화 (최소 360px)', '우하단 그립 더블클릭'],
                  ].map(([desc, keyLabel]) => (
                    <div key={desc} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-[13px]">
                      <span>{desc}</span>
                      <Badge variant="secondary" className="rounded-md border-input px-1.5 py-0.5 font-mono text-xs text-foreground">
                        {keyLabel}
                      </Badge>
                    </div>
                  ))}
                </div>

                <Separator />
                <div className="flex items-center justify-between gap-4 max-[720px]:flex-col max-[720px]:items-start">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong className="text-sm font-semibold">모든 설정 초기화</strong>
                    <span className="text-[13px] text-muted-foreground">테마, 그리드, 시작 주소, 기본 프레임 및 사용자 정의 프리셋을 처음 상태로 되돌립니다.</span>
                  </div>
                  <Button type="button" variant="outline" id="option-reset-all" onClick={onResetAll}>
                    <RotateCcw className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>전체 초기화</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </div>
      </Tabs>
    </section>
  );
}
