import { deviceFoldGuide } from '../../../shared/devices.ts';
import type { DeviceScreen, Preset } from '../../../shared/ipc.ts';

export type DeviceKind = 'phone' | 'tablet' | 'laptop' | 'monitor' | 'fold';

export const kindNames: Record<DeviceKind, string> = {
  phone: '휴대폰',
  tablet: '태블릿',
  laptop: '노트북',
  monitor: '데스크톱 모니터',
  fold: '폴더블',
};

export function deviceKind(model: Preset): DeviceKind {
  if (model.open) return 'fold';
  if (!model.mobile)
    return model.id.startsWith('macbook-') || model.closed.width <= 1366 ? 'laptop' : 'monitor';
  return Math.min(model.closed.width, model.closed.height) >= 600 ? 'tablet' : 'phone';
}

function formatScreenSize(s: DeviceScreen): string {
  return `${s.width}×${s.height}`;
}

export function sizeText(model: Preset): string {
  return model.open
    ? `접힘 ${formatScreenSize(model.closed)} · 펼침 ${formatScreenSize(model.open)}`
    : formatScreenSize(model.closed);
}

export function DeviceMock({
  model,
  box,
  posture = 'closed',
}: {
  model: Preset;
  box: number;
  posture?: 'closed' | 'open';
}) {
  const kind = deviceKind(model);
  const screen = posture === 'open' && model.open ? model.open : model.closed;
  const guide = posture === 'open' && model.open ? deviceFoldGuide(model, 'open') : undefined;
  const desk = kind === 'laptop' || kind === 'monitor';
  const scale = Math.min(box / screen.width, (box * (desk ? 0.74 : 1)) / screen.height);
  const width = screen.width * scale;
  const height = screen.height * scale;
  const short = Math.min(width, height);
  const handheld = kind === 'phone' || kind === 'fold';

  return (
    <span
      className={`device-mock ${kind}${posture === 'open' ? ' open' : ''}`}
      style={{ width: box, height: box }}
    >
      <span
        className="display"
        style={{
          width,
          height,
          borderWidth: Math.max(1.5, short * (handheld ? 0.05 : kind === 'tablet' ? 0.045 : 0.025)),
          borderRadius: Math.max(1.5, short * (handheld ? 0.16 : kind === 'tablet' ? 0.07 : 0.015)),
        }}
      >
        {guide?.positions.map(pos => (
          <span
            key={`${guide.axis}-${pos}`}
            className={`device-mock-crease ${guide.axis}`}
            style={
              guide.axis === 'vertical'
                ? { left: `${(pos * 100).toFixed(2)}%` }
                : { top: `${(pos * 100).toFixed(2)}%` }
            }
          />
        ))}
      </span>
      {desk && (
        <span className="base" style={{ width: width * (kind === 'laptop' ? 1.16 : 0.34) }} />
      )}
    </span>
  );
}
