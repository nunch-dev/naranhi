/// <reference types="vite/client" />
import type { PaneBridge } from '../shared/ipc.ts';

declare global {
  interface Window {
    pane: PaneBridge;
  }
}
