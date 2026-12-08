import { movedFrameOrder } from '../../shared/frames.ts';

export function moveResponsiveOrder<P extends { readonly id: string }, S>(
  active: readonly P[],
  selected: readonly S[],
  sourceId: unknown,
  targetId: unknown,
): { active: P[]; selected: S[] } | undefined {
  const from = active.findIndex(pane => pane.id === sourceId);
  const to = active.findIndex(pane => pane.id === targetId);
  const nextActive = movedFrameOrder(active, from, to);
  const nextSelected = movedFrameOrder(selected, from, to);
  if (nextActive && nextSelected) return { active: nextActive, selected: nextSelected };
}
