import * as React from 'react';
import { dragFrameScale, fitFrame } from '../../../shared/frames.ts';
import type { FrameSize } from '../../../shared/frames.ts';
import {
  layoutHorizontalStrip,
  previewHorizontalStrip,
  reorderHorizontalIndex,
  STRIP_GAP,
} from '../../../shared/grid-layout.ts';
import type { StripItem, StripPlacement } from '../../../shared/grid-layout.ts';
import type { DragPreview } from './frame-layout.ts';

type StripLayout = { stripItems: StripItem[]; placementById: ReadonlyMap<string, StripPlacement> };
type ResizeDrag = {
  id: string;
  pointer: number;
  x: number;
  y: number;
  start: number;
  screen: FrameSize;
};
type StripDrag = {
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
};

// 반응형 카드의 모서리 크기 조절과 스트립 순서 변경을 처리합니다.
// 드롭된 순서 변경은 메인 프로세스의 다음 상태가 확정하거나 대체할 때까지 화면 순서를 유지합니다.
export function useFrameGestures({
  canvasRef,
  panesRef,
  responsive,
  capacity,
  syncFrames,
  onResizeScale,
  moveFrame,
}: {
  canvasRef: React.RefObject<HTMLDivElement | null>;
  panesRef: React.RefObject<HTMLElement | null>;
  responsive: boolean;
  capacity: FrameSize;
  syncFrames: () => void;
  onResizeScale: (id: string, scale: number) => void;
  moveFrame: (id: string, targetId: string) => Promise<unknown>;
}) {
  const [dragPreview, setDragPreview] = React.useState<DragPreview | null>(null);
  const [optimisticOrderIds, setOptimisticOrderIds] = React.useState<string[] | null>(null);
  const [resizing, setResizing] = React.useState(false);
  const placeholderRef = React.useRef<HTMLDivElement>(null);
  const pendingMoveRef = React.useRef<{ expectedIds: string[] } | null>(null);
  const resizingRef = React.useRef(false);
  const resizeDragRef = React.useRef<ResizeDrag | null>(null);
  const stripDragRef = React.useRef<StripDrag | null>(null);
  const dragScrollDirRef = React.useRef(0);
  const dragScrollFrameRef = React.useRef(0);
  const runStripDragScrollRef = React.useRef<() => void>(() => {});

  React.useEffect(() => {
    resizingRef.current = resizing;
  }, [resizing]);

  const isDragging = React.useCallback(
    () => resizingRef.current || Boolean(stripDragRef.current?.active),
    [],
  );

  const settleMove = React.useCallback(
    (next: { mode: string; items: readonly { id: string }[] }) => {
      if (!pendingMoveRef.current) return;
      const incomingIds = next.items.map(i => i.id);
      const expectedIds = pendingMoveRef.current.expectedIds;
      const sameSet =
        incomingIds.length === expectedIds.length &&
        expectedIds.every(id => incomingIds.includes(id));
      const matchedOrder = sameSet && incomingIds.every((id, index) => id === expectedIds[index]);
      if (next.mode !== 'responsive' || !sameSet || matchedOrder) {
        pendingMoveRef.current = null;
        setOptimisticOrderIds(null);
      }
    },
    [],
  );

  const restoreDraggedCard = React.useCallback(() => {
    const sd = stripDragRef.current;
    if (!sd?.active || !panesRef.current) return;
    const card = panesRef.current.querySelector<HTMLElement>(`.pane-card[data-pane="${sd.id}"]`);
    if (card) card.style.transform = `translate3d(${sd.floatX}px, 0, 0)`;
  }, [panesRef]);

  const startResize = (
    id: string,
    screen: FrameSize,
    e: React.PointerEvent<HTMLButtonElement>,
    beginScale: () => number,
  ) => {
    if (e.button !== 0 || resizeDragRef.current || stripDragRef.current) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.focus({ preventScroll: true });
    try {
      target.setPointerCapture(e.pointerId);
    } catch {}
    resizeDragRef.current = {
      id,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      start: beginScale(),
      screen,
    };
    resizingRef.current = true;
    setResizing(true);
    syncFrames();
  };

  const applyStripPlacements = React.useCallback(
    (placements: readonly StripPlacement[], draggedId?: string) => {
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
    },
    [panesRef],
  );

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
        Math.round(
          sd.originX + (clientX - sd.startClientX) + (canvas.scrollLeft - sd.startScrollLeft),
        ),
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
    [applyStripPlacements, canvasRef, panesRef],
  );

  const runStripDragScroll = React.useCallback(() => {
    dragScrollFrameRef.current = 0;
    const canvas = canvasRef.current;
    const sd = stripDragRef.current;
    if (!canvas || !sd?.active || !dragScrollDirRef.current) return;
    canvas.scrollLeft += dragScrollDirRef.current * 14;
    updateStripDragPosition(sd.lastClientX);
    dragScrollFrameRef.current = requestAnimationFrame(() => runStripDragScrollRef.current());
  }, [canvasRef, updateStripDragPosition]);

  React.useEffect(() => {
    runStripDragScrollRef.current = runStripDragScroll;
  }, [runStripDragScroll]);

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
        ph.getBoundingClientRect();
        ph.style.transition = '';
      }
      card.classList.add('grid-dragging');
      canvasRef.current?.classList.add('reordering');
      setDragPreview({ id: d.id, originX: d.originX, targetIndex: d.targetIndex });
      syncFrames();
    },
    [canvasRef, syncFrames],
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
          void moveFrame(d.id, targetId).finally(() => {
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
  }, [applyStripPlacements, canvasRef, moveFrame, panesRef, syncFrames]);

  const startStripDrag = (id: string, e: React.PointerEvent<HTMLElement>, layout: StripLayout) => {
    if (!responsive || e.button !== 0 || stripDragRef.current || resizeDragRef.current) return;
    const targetEl = e.target instanceof Element ? e.target : null;
    if (targetEl?.closest('button, select, input')) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const initialIndex = layout.stripItems.findIndex(i => i.id === id);
    const placement = layout.placementById.get(id);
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
      items: layout.stripItems,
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
        onResizeScale(rd.id, fitFrame(rd.screen, capacity, value).scale);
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
      dragScrollDirRef.current =
        e.clientX - area.left < 44 ? -1 : area.right - e.clientX < 44 ? 1 : 0;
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
  }, [
    activateStripDrag,
    canvasRef,
    capacity,
    finishStripDrag,
    onResizeScale,
    panesRef,
    runStripDragScroll,
    syncFrames,
    updateStripDragPosition,
  ]);

  return {
    placeholderRef,
    resizing,
    dragPreview,
    optimisticOrderIds,
    isDragging,
    settleMove,
    restoreDraggedCard,
    startResize,
    startStripDrag,
  };
}
