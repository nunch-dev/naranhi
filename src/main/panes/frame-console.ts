import type { ConsoleEntry } from '../../shared/ipc.ts';

const entryLimit = 300;
const messageLimit = 2048;
const batchMs = 100;

export function createFrameConsole<Source extends object>(
  publish: (entries: ConsoleEntry[]) => void,
) {
  const retained = new Map<number, { source: Source; entry: ConsoleEntry }>();
  let nextId = 0;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const snapshot = () => Array.from(retained.values(), ({ entry }) => entry);

  function schedule() {
    if (pending !== undefined) return;
    pending = setTimeout(() => {
      pending = undefined;
      publish(snapshot());
    }, batchMs);
  }

  return {
    record(source: Source, value: Omit<ConsoleEntry, 'id'>) {
      const id = ++nextId;
      if (retained.size === entryLimit) {
        const oldest = retained.keys().next();
        if (!oldest.done) retained.delete(oldest.value);
      }
      const message =
        value.message.length > messageLimit
          ? value.message.slice(0, messageLimit - 1) + '…'
          : value.message;
      retained.set(id, { source, entry: { ...value, message, id } });
      schedule();
    },
    snapshot,
    sourceFor(id: number) {
      return retained.get(id)?.source;
    },
    purge(source: Source) {
      const previousSize = retained.size;
      for (const [id, row] of retained) {
        if (row.source === source) retained.delete(id);
      }
      if (previousSize !== retained.size) schedule();
    },
    clear() {
      if (!retained.size) return;
      retained.clear();
      schedule();
    },
  };
}
