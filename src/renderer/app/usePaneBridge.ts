import type { PaneState } from '../../shared/ipc.ts';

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

export function getInitialPaneState(): PaneState | null {
  return bufferedState;
}

export function subscribePaneState(handler: (state: PaneState) => void): () => void {
  stateListener = handler;
  if (bufferedState) handler(bufferedState);
  return () => {
    if (stateListener === handler) stateListener = null;
  };
}

export function subscribeOpenOptions(handler: () => void): () => void {
  openOptionsListener = handler;
  if (pendingOpenOptions) {
    pendingOpenOptions = false;
    handler();
  }
  return () => {
    if (openOptionsListener === handler) openOptionsListener = null;
  };
}
