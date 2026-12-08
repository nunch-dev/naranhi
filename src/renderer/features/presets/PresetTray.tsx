import {
  ArrowUpDown,
  Camera,
  ChevronDown,
  Columns3,
  CopyPlus,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import * as React from 'react';
import { filterDevicePresets } from '../../../shared/devices.ts';
import type { Preset } from '../../../shared/ipc.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Input } from '../../ui/input.tsx';
import { StudioTooltip } from '../../ui/tooltip.tsx';
import { DeviceMock, deviceKind, kindNames, sizeText } from './DeviceMock.tsx';

export function PresetTray({
  presets,
  selectedPresetId,
  presetOpen,
  responsiveEnabled,
  capturingAll,
  onCaptureAll,
  itemCount,
  chromium,
  fitMode,
  onSelectPreset,
  onOpenChange,
  onAddDevice,
  onAddPair,
  onQuickAdd,
  onFitAll,
  onFitHeight,
  onApplyAllScale,
  onResetAllScales,
}: {
  presets: Preset[];
  selectedPresetId: string;
  presetOpen: boolean;
  responsiveEnabled: boolean;
  capturingAll: boolean;
  onCaptureAll: () => void;
  itemCount: number;
  chromium: string;
  fitMode: 'manual' | 'fit-all' | 'fit-height';
  onSelectPreset: (id: string) => void;
  onOpenChange: (open: boolean) => void;
  onAddDevice: () => void;
  onAddPair: () => void;
  onQuickAdd: (presetId: string, pair: boolean) => void;
  onFitAll: () => void;
  onFitHeight: () => void;
  onApplyAllScale: (scale: number) => void;
  onResetAllScales: () => void;
}) {
  const pickerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const [highlightedId, setHighlightedId] = React.useState(selectedPresetId);
  const [prevSelectedPresetId, setPrevSelectedPresetId] = React.useState(selectedPresetId);
  const [prevPresetOpen, setPrevPresetOpen] = React.useState(presetOpen);
  const [query, setQuery] = React.useState('');
  const [selectedGroup, setSelectedGroup] = React.useState('all');

  if (selectedPresetId !== prevSelectedPresetId) {
    setPrevSelectedPresetId(selectedPresetId);
    setHighlightedId(selectedPresetId);
  }
  if (presetOpen !== prevPresetOpen) {
    setPrevPresetOpen(presetOpen);
    if (presetOpen) {
      setHighlightedId(selectedPresetId);
    } else {
      setQuery('');
      setSelectedGroup('all');
    }
  }

  React.useEffect(() => {
    if (presetOpen) {
      searchRef.current?.focus();
    }
  }, [presetOpen]);

  React.useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (
        presetOpen &&
        pickerRef.current &&
        !(e.target instanceof Node && pickerRef.current.contains(e.target))
      ) {
        onOpenChange(false);
      }
    };
    const onBlur = () => onOpenChange(false);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [presetOpen, onOpenChange]);

  const groupCounts = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const p of presets) {
      map.set(p.group, (map.get(p.group) ?? 0) + 1);
    }
    return Array.from(map.entries());
  }, [presets]);

  const filteredPresets = React.useMemo(
    () => filterDevicePresets(presets, query, selectedGroup),
    [presets, query, selectedGroup],
  );

  const activeId = filteredPresets.some(p => p.id === highlightedId)
    ? highlightedId
    : (filteredPresets[0]?.id ?? selectedPresetId);

  const currentModel = presets.find(p => p.id === selectedPresetId);
  const previewModel = presets.find(p => p.id === activeId) ?? currentModel;
  const groups = React.useMemo(() => {
    const map = new Map<string, Preset[]>();
    for (const p of filteredPresets) {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    }
    return Array.from(map.entries());
  }, [filteredPresets]);

  const choose = (id: string) => {
    onSelectPreset(id);
    onOpenChange(false);
    triggerRef.current?.focus();
  };

  const highlight = (id: string) => {
    setHighlightedId(id);
    document.getElementById('preset-option-' + id)?.scrollIntoView({ block: 'nearest' });
  };

  const handleNavKeyDown = (e: React.KeyboardEvent) => {
    const ids = filteredPresets.map(p => p.id);
    if (e.key === 'Escape') {
      e.preventDefault();
      if (query) {
        setQuery('');
        return;
      }
      onOpenChange(false);
      triggerRef.current?.focus();
      return;
    }
    if (!ids.length) return;
    const at = Math.max(0, ids.indexOf(activeId));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      highlight(ids[(at + (e.key === 'ArrowDown' ? 1 : ids.length - 1)) % ids.length]);
    } else if (e.key === 'Home' || e.key === 'End') {
      if (e.target === searchRef.current) return;
      e.preventDefault();
      highlight(ids[e.key === 'Home' ? 0 : ids.length - 1]);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeId && ids.includes(activeId)) choose(activeId);
    } else if (e.key === ' ' && e.target !== searchRef.current) {
      e.preventDefault();
      if (activeId && ids.includes(activeId)) choose(activeId);
    } else if (e.key === 'Tab' && e.target === listRef.current) {
      onOpenChange(false);
    }
  };

  return (
    <section
      id="preset-tray"
      aria-label="기기 프리셋"
      className="flex items-center gap-2 px-3.5 text-[13px] whitespace-nowrap"
    >
      <span id="preset-label" className="font-medium text-muted-foreground">
        기기 프리셋
      </span>

      <div ref={pickerRef} className="preset-picker relative">
        <Button
          ref={triggerRef}
          type="button"
          variant="outline"
          id="preset"
          aria-haspopup="listbox"
          aria-expanded={presetOpen}
          aria-labelledby="preset-label preset-current"
          disabled={!responsiveEnabled || !presets.length}
          onClick={() => onOpenChange(!presetOpen)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              onOpenChange(true);
            }
          }}
          className="h-8 w-[clamp(220px,24vw,340px)] justify-start gap-2 px-2.5 text-left text-[13px]"
        >
          <span className="preset-mock flex shrink-0 items-center">
            {currentModel && <DeviceMock model={currentModel} box={20} />}
          </span>
          <span id="preset-current" className="min-w-0 flex-1 truncate font-semibold">
            {currentModel?.name ?? ''}
          </span>
          <span className="preset-size max-w-[46%] truncate font-mono text-xs text-muted-foreground tabular-nums max-[980px]:hidden">
            {currentModel ? sizeText(currentModel) : ''}
          </span>
          <ChevronDown
            className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${presetOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </Button>

        <div
          id="preset-menu"
          hidden={!presetOpen}
          className="absolute top-[calc(100%+6px)] left-0 z-20 grid h-[min(560px,calc(100vh-140px))] w-[min(860px,calc(100vw-64px))] grid-cols-[minmax(0,1fr)_264px] overflow-hidden rounded-xl border border-input bg-card whitespace-normal"
        >
          <div className="flex min-h-0 flex-col">
            <div className="flex flex-col gap-2 border-b border-border p-2.5">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  ref={searchRef}
                  id="preset-search"
                  type="text"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  onKeyDown={handleNavKeyDown}
                  placeholder="기기 이름, 갤럭시, 해상도(412) 검색..."
                  aria-label="기기 프리셋 검색"
                  className="h-9 pr-8 pl-9 text-[13.5px]"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="검색어 지우기"
                    onClick={() => {
                      setQuery('');
                      searchRef.current?.focus();
                    }}
                    className="absolute right-1.5 grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1" role="group" aria-label="프리셋 카테고리">
                <button
                  type="button"
                  onClick={() => setSelectedGroup('all')}
                  className={[
                    'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium transition-colors cursor-pointer',
                    selectedGroup === 'all'
                      ? 'bg-brand-soft text-brand-ink font-semibold'
                      : 'bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground',
                  ].join(' ')}
                >
                  <span>전체</span>
                  <span className="font-mono text-[11.5px] opacity-75">{presets.length}</span>
                </button>
                {groupCounts.map(([groupName, count]) => (
                  <button
                    key={groupName}
                    type="button"
                    onClick={() => setSelectedGroup(groupName)}
                    className={[
                      'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium transition-colors cursor-pointer',
                      selectedGroup === groupName
                        ? 'bg-brand-soft text-brand-ink font-semibold'
                        : 'bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground',
                    ].join(' ')}
                  >
                    <span>{groupName}</span>
                    <span className="font-mono text-[11.5px] opacity-75">{count}</span>
                  </button>
                ))}
              </div>
            </div>

            <div
              ref={listRef}
              id="preset-list"
              role="listbox"
              aria-labelledby="preset-label"
              aria-activedescendant={activeId ? 'preset-option-' + activeId : undefined}
              tabIndex={-1}
              className="min-h-0 flex-1 overflow-y-auto p-2.5 outline-none"
              onKeyDown={handleNavKeyDown}
            >
              {!groups.length ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
                  <p className="text-sm">일치하는 기기 프리셋이 없습니다.</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setQuery('');
                      setSelectedGroup('all');
                      searchRef.current?.focus();
                    }}
                  >
                    필터 초기화
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {groups.map(([groupName, groupPresets], gi) => (
                    <div key={groupName} role="group" aria-labelledby={`preset-group-${gi}`}>
                      <div
                        id={`preset-group-${gi}`}
                        className="preset-group sticky -top-2.5 z-[1] mb-1.5 bg-card/95 px-1 py-1 text-[12.5px] font-semibold tracking-wide text-muted-foreground backdrop-blur-xs"
                      >
                        {groupName}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {groupPresets.map(model => {
                          const isActive = model.id === activeId;
                          const isSelected = model.id === selectedPresetId;
                          return (
                            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
                            <div
                              key={model.id}
                              id={`preset-option-${model.id}`}
                              role="option"
                              aria-selected={isSelected}
                              data-id={model.id}
                              onPointerMove={() => {
                                if (activeId !== model.id) highlight(model.id);
                              }}
                              onClick={() => choose(model.id)}
                              className={[
                                'flex min-h-[54px] cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-1.5 transition-colors',
                                isSelected
                                  ? 'border-brand bg-brand-soft text-brand-ink'
                                  : isActive
                                    ? 'border-input bg-accent text-foreground'
                                    : 'border-border bg-secondary/45 text-foreground hover:border-input hover:bg-accent',
                              ].join(' ')}
                            >
                              <DeviceMock model={model} box={30} />
                              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="truncate text-[13.5px] leading-tight font-semibold">
                                  {model.name}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate font-mono text-xs text-muted-foreground tabular-nums">
                                    {sizeText(model)}
                                  </span>
                                  {model.open && (
                                    <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                                      폴더블
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <aside
            id="preset-preview"
            className="flex flex-col items-center justify-between gap-3 border-l border-border p-4 text-center"
          >
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5">
              <div className="preview-stage flex min-h-[190px] items-center justify-center gap-3.5">
                {previewModel &&
                  (previewModel.open ? (
                    <>
                      <span className="flex flex-col items-center gap-1.5 text-xs text-muted-foreground">
                        <DeviceMock model={previewModel} box={96} posture="closed" />
                        <span>접힘</span>
                      </span>
                      <span className="flex flex-col items-center gap-1.5 text-xs text-muted-foreground">
                        <DeviceMock model={previewModel} box={96} posture="open" />
                        <span>펼침</span>
                      </span>
                    </>
                  ) : (
                    <DeviceMock model={previewModel} box={168} />
                  ))}
              </div>
              <strong className="text-[15px] font-semibold">{previewModel?.name ?? ''}</strong>
              <span className="font-mono text-[12.5px] text-muted-foreground tabular-nums">
                {previewModel
                  ? `${kindNames[deviceKind(previewModel)]} · ${sizeText(previewModel)} · ${previewModel.closed.dpr}x`
                  : ''}
              </span>
            </div>

            {previewModel && (
              <div className="flex w-full flex-col gap-1.5 pt-1">
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={!responsiveEnabled}
                  onClick={() => {
                    onQuickAdd(previewModel.id, false);
                    onOpenChange(false);
                  }}
                  className="w-full"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>이 기기 바로 추가</span>
                </Button>
                {previewModel.open && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!responsiveEnabled}
                    onClick={() => {
                      onQuickAdd(previewModel.id, true);
                      onOpenChange(false);
                    }}
                    className="w-full"
                  >
                    <CopyPlus className="size-3.5 text-brand-ink" aria-hidden="true" />
                    <span>접힘·펼침 함께 추가</span>
                  </Button>
                )}
              </div>
            )}
          </aside>
        </div>
      </div>

      <StudioTooltip label="선택한 기기 화면 추가" side="bottom">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          id="add-device"
          aria-label="선택한 기기 화면 추가"
          disabled={!responsiveEnabled || !currentModel}
          onClick={onAddDevice}
          className="text-brand-ink"
        >
          <Plus className="size-4" aria-hidden="true" />
        </Button>
      </StudioTooltip>

      <StudioTooltip label="폴더블 접힘·펼침 화면 함께 추가" side="bottom">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          id="add-pair"
          aria-label="폴더블 접힘·펼침 화면 함께 추가"
          disabled={!responsiveEnabled || !currentModel?.open}
          onClick={onAddPair}
          className="text-brand-ink"
        >
          <CopyPlus className="size-4" aria-hidden="true" />
        </Button>
      </StudioTooltip>

      {responsiveEnabled && (
        <>
          <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
          <div
            id="scale-controls"
            className="inline-flex items-center gap-0.5 rounded-[9px] border border-border bg-secondary p-0.5"
            role="group"
            aria-label="전체 프레임 크기 옵션"
          >
            <StudioTooltip label="열린 모든 프레임을 현재 창 폭에 한눈에 맞춤" side="bottom">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                id="scale-fit-all"
                aria-pressed={fitMode === 'fit-all'}
                onClick={onFitAll}
                className={
                  fitMode === 'fit-all'
                    ? 'h-[26px] rounded-[6px] bg-card px-2.5 text-[12.5px] font-semibold text-foreground shadow-xs hover:bg-card'
                    : 'h-[26px] rounded-[6px] px-2.5 text-[12.5px] text-muted-foreground hover:text-foreground'
                }
              >
                <Columns3 className="size-3.5" aria-hidden="true" />
                <span>창에 맞춤</span>
              </Button>
            </StudioTooltip>

            <StudioTooltip label="각 프레임을 작업 공간 높이에 최대한 맞춤" side="bottom">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                id="scale-fit-height"
                aria-pressed={fitMode === 'fit-height'}
                onClick={onFitHeight}
                className={
                  fitMode === 'fit-height'
                    ? 'h-[26px] rounded-[6px] bg-card px-2.5 text-[12.5px] font-semibold text-foreground shadow-xs hover:bg-card'
                    : 'h-[26px] rounded-[6px] px-2.5 text-[12.5px] text-muted-foreground hover:text-foreground'
                }
              >
                <ArrowUpDown className="size-3.5" aria-hidden="true" />
                <span>높이 맞춤</span>
              </Button>
            </StudioTooltip>

            {(
              [
                [0.5, '50%'],
                [0.75, '75%'],
                [1, '100%'],
              ] as const
            ).map(([presetScale, label]) => (
              <StudioTooltip key={label} label={`모든 프레임을 ${label} 배율로 설정`} side="bottom">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  data-scale-all={String(presetScale)}
                  onClick={() => onApplyAllScale(presetScale)}
                  className="h-[26px] rounded-[6px] px-2 font-mono text-xs text-muted-foreground hover:text-foreground max-[980px]:hidden"
                >
                  {label}
                </Button>
              </StudioTooltip>
            ))}

            <StudioTooltip label="모든 프레임 배율을 기본값으로 초기화" side="bottom">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                id="scale-reset-all"
                aria-label="모든 프레임 배율 초기화"
                onClick={onResetAllScales}
                className="size-[26px] rounded-[6px] text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
              </Button>
            </StudioTooltip>
          </div>
          <StudioTooltip label="열린 모든 프레임을 PNG 한 장으로 저장" side="bottom">
            <Button
              type="button"
              id="capture-all"
              variant="outline"
              size="sm"
              aria-label="전체 PNG 저장"
              aria-busy={capturingAll}
              disabled={!itemCount || capturingAll}
              onClick={onCaptureAll}
            >
              <Camera className="size-4" aria-hidden="true" />
              <span className="max-[1100px]:hidden">
                {capturingAll ? '저장 중…' : '전체 PNG 저장'}
              </span>
            </Button>
          </StudioTooltip>
        </>
      )}

      <div className="tray-meta ml-auto flex min-w-0 items-center gap-2 text-muted-foreground">
        <span id="pane-count" className="shrink-0 text-[12.5px] font-medium tabular-nums">
          {responsiveEnabled ? `${itemCount}개 화면` : '계정 화면 2개'}
        </span>
        <Badge id="engine" variant="secondary" className="font-mono text-xs tabular-nums">
          Chromium {chromium}
        </Badge>
      </div>
    </section>
  );
}
