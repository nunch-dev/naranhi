import { Fingerprint, X } from 'lucide-react';
import * as React from 'react';
import { commonUserAgents } from '../../../shared/devices.ts';
import { maxUserAgentLength, userAgentInput } from '../../../shared/frame-conditions.ts';
import type { PaneItem } from '../../../shared/ipc.ts';
import { Button } from '../../ui/button.tsx';

// UA 문자열은 단일 헤더 줄이어야 하므로, 붙여넣은 줄바꿈은 검증 실패 대신 공백으로 변환합니다.
const singleLine = (value: string) => value.replace(/\s*[\r\n]+\s*/g, ' ');

export function UserAgentDialog({
  item,
  frameLabel,
  chromium,
  onApply,
  onClose,
}: {
  item: PaneItem;
  frameLabel: string;
  chromium: string;
  onApply: (userAgent: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = React.useState(item.customUserAgent ?? item.userAgent);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const fieldRef = React.useRef<HTMLTextAreaElement>(null);
  const valid = userAgentInput(draft) !== undefined;
  const picks = React.useMemo(
    () => [
      { id: 'default', label: '이 기기 기본값', userAgent: item.defaultUserAgent },
      ...commonUserAgents(chromium),
    ],
    [chromium, item.defaultUserAgent],
  );

  React.useEffect(() => {
    fieldRef.current?.focus();
    fieldRef.current?.select();
  }, []);

  function submit() {
    if (valid) onApply(draft);
  }

  function choose(userAgent: string) {
    setDraft(userAgent);
    fieldRef.current?.focus();
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4"
      onPointerDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-agent-title"
        aria-describedby="user-agent-target"
        data-user-agent-dialog
        className="grid w-full max-w-[680px] gap-4 rounded-xl border border-border bg-card p-5 text-foreground shadow-[var(--popover-shadow)]"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          } else if (event.key === 'Tab') {
            // 페이지 뷰가 숨겨진 동안 키보드 포커스가 대화상자 안에 머물도록 합니다.
            const controls = [
              ...(panelRef.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled), textarea',
              ) ?? []),
            ];
            const edge = event.shiftKey ? controls[0] : controls[controls.length - 1];
            if (document.activeElement === edge) {
              event.preventDefault();
              (event.shiftKey ? controls[controls.length - 1] : controls[0])?.focus();
            }
          }
        }}
      >
        <header className="flex items-start gap-3">
          <span
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-ink"
            aria-hidden="true"
          >
            <Fingerprint className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="user-agent-title" className="text-[16px] font-semibold">
              User-Agent 변경
            </h2>
            <p id="user-agent-target" className="mt-0.5 text-[13px] text-muted-foreground">
              <span className="font-medium text-foreground">{frameLabel}</span>에만 적용되고,
              적용하면 페이지를 다시 불러와요.
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="닫기" onClick={onClose}>
            <X className="size-4" aria-hidden="true" />
          </Button>
        </header>

        <form
          className="grid gap-4"
          onSubmit={event => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor="user-agent-field" className="text-[13px] font-medium">
                User-Agent
              </label>
              <span
                className="font-mono text-[11.5px] text-muted-foreground tabular-nums"
                aria-hidden="true"
              >
                {draft.trim().length} / {maxUserAgentLength}
              </span>
            </div>
            <textarea
              ref={fieldRef}
              id="user-agent-field"
              data-user-agent-input
              rows={4}
              spellCheck={false}
              autoComplete="off"
              maxLength={maxUserAgentLength}
              aria-invalid={!valid}
              aria-describedby="user-agent-help"
              value={draft}
              onChange={event => setDraft(singleLine(event.currentTarget.value))}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit();
                }
              }}
              className="min-h-[104px] w-full resize-y rounded-md border border-border bg-secondary px-3 py-2 font-mono text-[12.5px] leading-relaxed break-all text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none aria-[invalid=true]:border-[var(--error)]"
            />
            <p
              id="user-agent-help"
              className={`text-[12px] ${valid ? 'text-muted-foreground' : 'font-medium text-[var(--error)]'}`}
            >
              {valid
                ? 'Enter로 적용해요. 비워 두고 적용하면 이 기기 기본값으로 돌아가요.'
                : '영문·숫자·기호(ASCII)만 쓸 수 있어요. 한글이나 특수 문자를 지워 주세요.'}
            </p>
          </div>

          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-[13px] font-medium">빠른 입력</legend>
            <div className="flex flex-wrap gap-1.5">
              {picks.map(pick => {
                const selected = draft.trim() === pick.userAgent;
                return (
                  <Button
                    key={pick.id}
                    type="button"
                    variant={selected ? 'accentSoft' : 'outline'}
                    size="xs"
                    data-user-agent-pick={pick.id}
                    aria-pressed={selected}
                    title={pick.userAgent}
                    onClick={() => choose(pick.userAgent)}
                  >
                    {pick.label}
                  </Button>
                );
              })}
            </div>
          </fieldset>

          <footer className="flex items-center gap-2 border-t border-border pt-4">
            {item.customUserAgent && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-action="user-agent-reset"
                onClick={() => onApply('')}
              >
                기본값으로 되돌리기
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={onClose}>
              취소
            </Button>
            <Button
              type="submit"
              variant="default"
              size="sm"
              data-action="user-agent-apply"
              disabled={!valid}
            >
              적용
            </Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
