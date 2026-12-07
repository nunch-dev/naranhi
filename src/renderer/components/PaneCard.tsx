import * as React from 'react';
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  CodeXml,
  Ellipsis,
  FoldHorizontal,
  GripVertical,
  Maximize2,
  Minus,
  Monitor,
  MoveDiagonal2,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  UnfoldHorizontal,
  X,
} from 'lucide-react';
import { isPageScheme } from '../../shared/frame-conditions.ts';
import type { PageScheme } from '../../shared/frame-conditions.ts';
import { MIN_FRAME_WIDTH } from '../../shared/frames.ts';
import type { FrameSize } from '../../shared/frames.ts';
import { consolePaneLabel } from '../../shared/pane-label.ts';
import type { PaneItem } from '../types.ts';
import { Button } from './ui/button.tsx';
import { Badge } from './ui/badge.tsx';
import { StudioTooltip } from './ui/tooltip.tsx';

const navigationLabels: Record<NonNullable<PaneItem['navigation']>, string> = {
  reference: '기준 화면',
  same: '',
  different: '따라가는 중',
  outside: '다른 사이트',
  moving: '이동 중',
};

const pageSchemes: Record<PageScheme, string> = { auto: '자동', light: '라이트', dark: '다크' };

export function PaneCard({
  index,
  total,
  mode,
  item,
  previewWidth,
  previewHeight,
  scale,
  x,
  isDragging,
  onCommand,
  onPageSchemeChange,
  onProfileChange,
  onMoveDelta,
  onStartResize,
  onStepResize,
  onResetScale,
  onZoomStep,
  onFitWindow,
  onActualSize,
  onStartDrag,
}: {
  index: number;
  total: number;
  mode: 'responsive' | 'sessions';
  item: PaneItem;
  previewWidth: number;
  previewHeight: number;
  scale: number;
  x: number;
  isDragging: boolean;
  onCommand: (action: string, index: number) => void;
  onPageSchemeChange: (paneId: string, scheme: PageScheme) => void;
  onProfileChange: (index: number, profile: string) => void;
  onMoveDelta: (index: number, delta: number) => void;
  onStartResize: (item: PaneItem, screen: FrameSize, e: React.PointerEvent<HTMLButtonElement>) => void;
  onStepResize: (item: PaneItem, screen: FrameSize, e: React.KeyboardEvent<HTMLButtonElement>) => void;
  onResetScale: (id: string) => void;
  onZoomStep: (item: PaneItem, screen: FrameSize, direction: 1 | -1) => void;
  onFitWindow: (item: PaneItem, screen: FrameSize) => void;
  onActualSize: (item: PaneItem, screen: FrameSize) => void;
  onStartDrag: (id: string, e: React.PointerEvent<HTMLElement>) => void;
}) {
  const screen = item.preset?.screen;
  const isLandscape = Boolean(screen && screen.width > screen.height);
  const isOpen = item.preset?.posture === 'open';
  const navLabel = item.navigation ? navigationLabels[item.navigation] : '';
  const isLeader = mode === 'responsive' && item.navigation === 'reference';
  const deviceTitle = item.preset?.name ?? (index === 0 ? '왼쪽' : '오른쪽');
  const inspectLabel = `${consolePaneLabel(mode, index, item)} 개발자 도구를 별도 창에서 열기`;
  const metricsText = screen
    ? `${screen.width}×${screen.height}${item.preset?.foldable ? (isOpen ? ' · 펼침' : ' · 접힘') : ''}`
    : '';
  const rotateLabel = isLandscape ? '세로 모드로 전환' : '가로 모드로 전환';
  const postureLabel = isOpen ? '폴더블 화면 접기' : '폴더블 화면 펼치기';
  const status = item.status === '준비됨' ? '' : item.status;
  const canRemove = mode === 'responsive' && total > 1;
  const [moreOpen, setMoreOpen] = React.useState(false);
  const moreButtonRef = React.useRef<HTMLButtonElement>(null);
  const moreActionsRef = React.useRef<HTMLDivElement>(null);
  const moreActionsId = `frame-${item.id}-more-actions`;

  const isInMoreActions = React.useCallback((target: EventTarget | null) => {
    return target instanceof Node &&
      (moreButtonRef.current?.contains(target) || moreActionsRef.current?.contains(target));
  }, []);

  React.useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!isInMoreActions(event.target)) setMoreOpen(false);
    };
    // The native preview does not send pointer events through the renderer DOM.
    const onWindowBlur = () => setMoreOpen(false);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [isInMoreActions, moreOpen]);

  function closeMoreAndRestoreFocus() {
    setMoreOpen(false);
    moreButtonRef.current?.focus();
  }

  const cardStyle: React.CSSProperties | undefined =
    mode === 'responsive'
      ? ({
          width: Math.max(MIN_FRAME_WIDTH, previewWidth),
          transform: `translate3d(${x}px, 0, 0)`,
          '--preview-width': `${previewWidth}px`,
          '--preview-height': `${previewHeight}px`,
        } as React.CSSProperties)
      : undefined;

  return (
    <article
      id={`frame-${item.id}`}
      className={`pane-card${isDragging ? ' grid-dragging' : ''}`}
      data-pane={item.id}
      data-leader={String(isLeader)}
      style={cardStyle}
    >
      <div
        className="pane-tools"
        onBlur={event => {
          if (moreOpen && !isInMoreActions(event.relatedTarget)) setMoreOpen(false);
        }}
        onKeyDown={event => {
          if (moreOpen && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeMoreAndRestoreFocus();
          }
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <div
            className="pane-heading flex-1"
            onPointerDown={e => {
              if (mode === 'responsive') onStartDrag(item.id, e);
            }}
          >
            <StudioTooltip label="드래그하여 좌우 순서 변경" side="top">
              <span className="frame-reorder shrink-0" aria-hidden="true">
                <GripVertical className="size-3.5" />
              </span>
            </StudioTooltip>
            <strong className="device min-w-0 truncate text-[13px] font-semibold text-foreground" title={deviceTitle}>
              {deviceTitle}
            </strong>
            {metricsText && (
              <span className="metrics shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                {metricsText}
              </span>
            )}
          </div>

          {mode === 'responsive' && (
            <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
              페이지 색상
              <select
                data-page-scheme
                value={item.pageScheme}
                onChange={e => {
                  const value = e.currentTarget.value;
                  if (isPageScheme(value)) onPageSchemeChange(item.id, value);
                }}
                className="h-6 rounded-[6px] border border-border bg-secondary px-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {Object.entries(pageSchemes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}

          <StudioTooltip label="추가 작업" side="top">
            <Button
              ref={moreButtonRef}
              type="button"
              variant={moreOpen ? 'accentSoft' : 'outline'}
              size="icon-xs"
              data-action="more"
              aria-label="추가 작업"
              aria-expanded={moreOpen}
              aria-controls={moreActionsId}
              onClick={event => {
                event.currentTarget.focus();
                setMoreOpen(!moreOpen);
              }}
              className="shrink-0"
            >
              <Ellipsis className="size-4" aria-hidden="true" />
            </Button>
          </StudioTooltip>
        </div>

        <div className="pane-actions">
          <div hidden={moreOpen} className="flex shrink-0 items-center gap-1">
            <select
              aria-label="로그인 프로필"
              hidden={mode === 'responsive'}
              value={item.profile}
              onChange={e => onProfileChange(index, e.target.value)}
              className="h-6 max-w-[108px] rounded-[6px] border border-border bg-secondary px-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="shared">공용</option>
              <option value="a">프로필 A</option>
              <option value="b">프로필 B</option>
              <option value="guest">임시 게스트</option>
            </select>

            <StudioTooltip label="이전 페이지로 이동" side="top">
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                data-action="back"
                aria-label="이전 페이지로 이동"
                onClick={() => onCommand('back', index)}
                className="text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
              </Button>
            </StudioTooltip>

            <StudioTooltip label={rotateLabel} side="top">
              <Button
                type="button"
                variant={isLandscape ? 'accentSoft' : 'outline'}
                size="icon-xs"
                data-action="rotate"
                data-orientation={isLandscape ? 'landscape' : 'portrait'}
                aria-label={rotateLabel}
                hidden={!item.preset?.mobile}
                onClick={() => onCommand('rotate', index)}
                className={isLandscape ? 'border-transparent' : 'text-muted-foreground hover:text-foreground'}
              >
                {isLandscape ? (
                  <RectangleVertical className="rotate-icon-portrait size-3.5" aria-hidden="true" />
                ) : (
                  <RectangleHorizontal className="rotate-icon-landscape size-3.5" aria-hidden="true" />
                )}
              </Button>
            </StudioTooltip>

            <StudioTooltip label={postureLabel} side="top">
              <Button
                type="button"
                variant="accentSoft"
                size="icon-xs"
                data-action="posture"
                data-posture={isOpen ? 'open' : 'closed'}
                aria-label={postureLabel}
                hidden={!item.preset?.foldable}
                onClick={() => onCommand('posture', index)}
              >
                {isOpen ? (
                  <FoldHorizontal className="posture-icon-close size-3.5" aria-hidden="true" />
                ) : (
                  <UnfoldHorizontal className="posture-icon-open size-3.5" aria-hidden="true" />
                )}
              </Button>
            </StudioTooltip>

            <StudioTooltip label="현재 화면 PNG로 저장" side="top">
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                data-action="capture"
                aria-label="현재 화면 PNG로 저장"
                onClick={() => onCommand('capture', index)}
                className="text-muted-foreground hover:text-foreground"
              >
                <Camera className="size-3.5" aria-hidden="true" />
              </Button>
            </StudioTooltip>
          </div>

          <div ref={moreActionsRef} id={moreActionsId} hidden={!moreOpen} className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-action="inspect"
              aria-label={inspectLabel}
              onClick={() => {
                closeMoreAndRestoreFocus();
                onCommand('inspect', index);
              }}
              className="h-6 gap-1 px-1.5"
            >
              <CodeXml className="size-3.5" aria-hidden="true" />
              개발자 도구
            </Button>
            {canRemove && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-action="device-remove"
                aria-label="이 기기 화면 닫기"
                onClick={() => {
                  closeMoreAndRestoreFocus();
                  onCommand('device-remove', index);
                }}
                className="h-6 gap-1 px-1.5 hover:border-transparent hover:bg-[var(--error-soft)] hover:text-[var(--error)]"
              >
                <X className="size-3.5" aria-hidden="true" />
                화면 닫기
              </Button>
            )}
          </div>

          {navLabel && (
            <Badge
              variant={
                item.navigation === 'reference'
                  ? 'accent'
                  : item.navigation === 'different' || item.navigation === 'outside'
                    ? 'destructive'
                    : 'secondary'
              }
              className="navigation-label ml-auto shrink-0 px-1.5 py-0.5 text-[11.5px] font-semibold"
              data-navigation={item.navigation ?? ''}
              title={navLabel}
            >
              {navLabel}
            </Badge>
          )}
          {status && (
            <span
              className={`status min-w-0 truncate text-xs text-muted-foreground${navLabel ? '' : ' ml-auto'}`}
              title={status}
            >
              {status}
            </span>
          )}
        </div>
      </div>

      <div className="frame-preview" aria-hidden="true">
        <span className="grid justify-items-center gap-1.5 p-3 text-center text-muted-foreground">
          <span className="mb-0.5 grid size-10 place-items-center rounded-xl bg-brand-soft text-brand-ink">
            <Monitor className="size-5" />
          </span>
          <span className="text-[15px] font-semibold text-foreground">웹페이지 미리보기</span>
          <span className="text-[13px] text-muted-foreground">상단 주소창에 주소를 입력하세요</span>
        </span>
        {item.preset?.foldGuide && (
          <div className="fold-guide-overlay" data-fold-axis={item.preset.foldGuide.axis} aria-hidden="true">
            {item.preset.foldGuide.positions.map((pos, idx) => {
              const guide = item.preset!.foldGuide!;
              const pct = `${(pos * 100).toFixed(4)}%`;
              const isVertical = guide.axis === 'vertical';
              const hingePx = guide.hingeWidth ? Math.max(8, Math.round(guide.hingeWidth * scale)) : 0;
              const coordStyle = isVertical ? { left: pct } : { top: pct };
              const bandStyle = hingePx
                ? { ...coordStyle, ...(isVertical ? { width: hingePx } : { height: hingePx }) }
                : coordStyle;
              const label = hingePx ? '힌지' : guide.positions.length > 1 ? `접힘선 ${idx + 1}` : '접힘선';
              return (
                <React.Fragment key={`${guide.axis}-${idx}`}>
                  <div className={`fold-guide-band ${guide.axis}${hingePx ? ' hinge' : ''}`} style={bandStyle} />
                  <div className={`fold-guide-line ${guide.axis}`} style={coordStyle} />
                  <span className={`fold-guide-tag ${guide.axis}`} style={coordStyle}>
                    {label}
                  </span>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>

      <div className="frame-footer">
        <div className="frame-scale-controls flex items-center gap-1">
          <StudioTooltip label="10% 축소" side="top">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              data-scale-action="zoom-out"
              aria-label="10% 축소"
              onClick={() => {
                if (screen) onZoomStep(item, screen, -1);
              }}
              className="text-muted-foreground hover:text-foreground"
            >
              <Minus className="size-3" aria-hidden="true" />
            </Button>
          </StudioTooltip>
          <StudioTooltip label="현재 배율 (클릭하여 기본 배율 초기화)" side="top">
            <button
              type="button"
              className="frame-scale cursor-pointer rounded bg-secondary px-1.5 py-0.5 text-xs text-foreground transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`현재 배율 ${Math.round(scale * 100)}%, 클릭하여 초기화`}
              onClick={() => onResetScale(item.id)}
            >
              {Math.round(scale * 100)}%
            </button>
          </StudioTooltip>
          <StudioTooltip label="10% 확대" side="top">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              data-scale-action="zoom-in"
              aria-label="10% 확대"
              onClick={() => {
                if (screen) onZoomStep(item, screen, 1);
              }}
              className="text-muted-foreground hover:text-foreground"
            >
              <Plus className="size-3" aria-hidden="true" />
            </Button>
          </StudioTooltip>
          <StudioTooltip label="이 프레임을 창 크기에 맞춤" side="top">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              data-scale-action="fit"
              aria-label="이 프레임을 창 크기에 맞춤"
              onClick={() => {
                if (screen) onFitWindow(item, screen);
              }}
              className="text-muted-foreground hover:text-foreground"
            >
              <Maximize2 className="size-3" aria-hidden="true" />
            </Button>
          </StudioTooltip>
          <StudioTooltip label="실제 크기 (100%, 창 최대치 이내)" side="top">
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-scale-action="actual"
              aria-label="실제 크기 100%"
              onClick={() => {
                if (screen) onActualSize(item, screen);
              }}
              className="h-6 px-2 font-mono text-[11.5px] text-muted-foreground hover:text-foreground"
            >
              1:1
            </Button>
          </StudioTooltip>
        </div>
        <div className="frame-view-controls flex items-center gap-1">
          <StudioTooltip label="화면 왼쪽으로 이동" side="left">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              className="move-left text-muted-foreground hover:text-foreground"
              aria-label="화면 왼쪽으로 이동"
              disabled={index === 0}
              onClick={() => onMoveDelta(index, -1)}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </Button>
          </StudioTooltip>
          <StudioTooltip label="화면 오른쪽으로 이동" side="left">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              className="move-right text-muted-foreground hover:text-foreground"
              aria-label="화면 오른쪽으로 이동"
              disabled={index === total - 1}
              onClick={() => onMoveDelta(index, 1)}
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </StudioTooltip>
          <StudioTooltip label="드래그·방향키로 크기 조절 (최소 360px · 더블클릭 초기화)" side="left">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              className="frame-grip text-brand-ink"
              aria-label="프레임 크기 조절"
              onPointerDown={e => {
                if (screen) onStartResize(item, screen, e);
              }}
              onDoubleClick={() => onResetScale(item.id)}
              onKeyDown={e => {
                if (screen) onStepResize(item, screen, e);
              }}
            >
              <MoveDiagonal2 className="size-3.5" aria-hidden="true" />
            </Button>
          </StudioTooltip>
        </div>
      </div>
    </article>
  );
}
