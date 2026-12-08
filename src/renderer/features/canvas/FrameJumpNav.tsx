import type { PaneItem } from '../../../shared/ipc.ts';

export const FRAME_JUMP_HEIGHT = 44;

type FrameJumpNavProps = {
  readonly items: readonly PaneItem[];
  readonly onJump: (id: string) => void;
};

export function FrameJumpNav({ items, onJump }: FrameJumpNavProps) {
  return (
    <nav className="frame-jump-nav" aria-label="열린 화면" style={{ height: FRAME_JUMP_HEIGHT }}>
      <span className="frame-jump-label" aria-hidden="true">
        열린 화면
      </span>
      <div className="frame-jump-chips">
        {items.map((item, index) => {
          const name = item.preset?.name ?? '미리보기';
          const posture = item.preset?.foldable
            ? ` · ${item.preset.posture === 'open' ? '펼침' : '접힘'}`
            : '';
          return (
            <button
              key={item.id}
              type="button"
              data-frame-jump={item.id}
              aria-controls={`frame-${item.id}`}
              aria-label={`화면 이동: ${index + 1}번 ${name}${posture}`}
              onClick={() => onJump(item.id)}
            >
              {index + 1}. {name}
              {posture}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
