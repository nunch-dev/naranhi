import { Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import type { Preset } from '../../../shared/ipc.ts';
import { Button } from '../../ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.tsx';
import { Input } from '../../ui/input.tsx';
import { Separator } from '../../ui/separator.tsx';
import { sizeText } from './DeviceMock.tsx';

// 프리셋 트레이에 표시되는 사용자 정의 기기 프리셋을 추가하고 삭제합니다.
export function CustomPresetsPanel({
  customPresets,
  onCommand,
  onFeedback,
}: {
  customPresets: Preset[];
  onCommand: (action: string, arg?: unknown, extra?: unknown) => Promise<unknown>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const [foldableOpen, setFoldableOpen] = React.useState(false);
  const customFormRef = React.useRef<HTMLFormElement>(null);
  const cpNameRef = React.useRef<HTMLInputElement>(null);
  const cpMobileRef = React.useRef<HTMLSelectElement>(null);
  const cpWidthRef = React.useRef<HTMLInputElement>(null);
  const cpHeightRef = React.useRef<HTMLInputElement>(null);
  const cpDprRef = React.useRef<HTMLInputElement>(null);
  const cpOpenWRef = React.useRef<HTMLInputElement>(null);
  const cpOpenHRef = React.useRef<HTMLInputElement>(null);

  const handleCustomPresetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onCommand('preset-add', {
      name: cpNameRef.current?.value ?? '',
      mobile: (cpMobileRef.current?.value ?? 'true') === 'true',
      width: Number(cpWidthRef.current?.value ?? 412),
      height: Number(cpHeightRef.current?.value ?? 915),
      dpr: Number(cpDprRef.current?.value ?? 2),
      openWidth: foldableOpen ? Number(cpOpenWRef.current?.value) : undefined,
      openHeight: foldableOpen ? Number(cpOpenHRef.current?.value) : undefined,
    });
    if (typeof res === 'string') {
      customFormRef.current?.reset();
      if (cpWidthRef.current) cpWidthRef.current.value = '412';
      if (cpHeightRef.current) cpHeightRef.current.value = '915';
      if (cpDprRef.current) cpDprRef.current.value = '2';
      setFoldableOpen(false);
      onFeedback('사용자 정의 프리셋을 추가했어요.');
    }
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>사용자 정의 기기 프리셋 추가</CardTitle>
          <CardDescription>
            자주 테스트하는 커스텀 해상도나 폴더블 기기를 상단 프리셋 목록에 추가합니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3.5">
          <Separator />
          <form
            ref={customFormRef}
            id="custom-preset-form"
            className="flex flex-col gap-3"
            onSubmit={e => {
              void handleCustomPresetSubmit(e);
            }}
          >
            <div className="grid grid-cols-3 gap-2.5 max-[720px]:grid-cols-1">
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">기기 이름</span>
                <Input
                  ref={cpNameRef}
                  id="cp-name"
                  type="text"
                  maxLength={48}
                  required
                  placeholder="예: Galaxy S25 Ultra"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">기기 유형</span>
                <select
                  ref={cpMobileRef}
                  id="cp-mobile"
                  defaultValue="true"
                  className="h-9 rounded-md border border-border bg-secondary px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <option value="true">모바일 / 태블릿 (터치)</option>
                  <option value="false">데스크톱 / 노트북</option>
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">가로 (CSS px)</span>
                <Input
                  ref={cpWidthRef}
                  id="cp-width"
                  type="number"
                  min={200}
                  max={3840}
                  required
                  defaultValue="412"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">세로 (CSS px)</span>
                <Input
                  ref={cpHeightRef}
                  id="cp-height"
                  type="number"
                  min={200}
                  max={2400}
                  required
                  defaultValue="915"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">배율 (DPR)</span>
                <Input
                  ref={cpDprRef}
                  id="cp-dpr"
                  type="number"
                  min={1}
                  max={4}
                  step="0.25"
                  defaultValue="2"
                />
              </label>
              <label className="flex h-9 cursor-pointer items-center gap-2 self-end text-[13.5px]">
                <input
                  id="cp-foldable"
                  type="checkbox"
                  checked={foldableOpen}
                  onChange={e => setFoldableOpen(e.target.checked)}
                  className="size-4 accent-brand"
                />
                <span>폴더블 (펼침 크기 포함)</span>
              </label>
            </div>

            <div
              id="cp-open-fields"
              hidden={!foldableOpen}
              className="grid grid-cols-2 gap-2.5 max-[720px]:grid-cols-1"
            >
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">
                  펼침 가로 (CSS px)
                </span>
                <Input
                  ref={cpOpenWRef}
                  id="cp-open-width"
                  type="number"
                  min={200}
                  max={3840}
                  placeholder="예: 840"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">
                  펼침 세로 (CSS px)
                </span>
                <Input
                  ref={cpOpenHRef}
                  id="cp-open-height"
                  type="number"
                  min={200}
                  max={2400}
                  placeholder="예: 900"
                />
              </label>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="default" id="cp-submit">
                <Plus className="size-3.5" aria-hidden="true" />
                <span>프리셋 추가</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>등록된 사용자 정의 프리셋</CardTitle>
          <CardDescription>추가한 커스텀 기기 프리셋을 확인하거나 삭제합니다.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul
            id="custom-presets-list"
            aria-label="사용자 정의 프리셋 목록"
            className="flex flex-col gap-1.5"
          >
            {!customPresets.length ? (
              <li className="rounded-lg border border-dashed border-border p-3.5 text-center text-[13.5px] text-muted-foreground">
                추가된 사용자 정의 프리셋이 아직 없습니다.
              </li>
            ) : (
              customPresets.map(preset => (
                <li
                  key={preset.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <strong className="truncate text-[13.5px] font-semibold">{preset.name}</strong>
                    <span className="font-mono text-[12.5px] text-muted-foreground tabular-nums">
                      {`${sizeText(preset)} · ${preset.closed.dpr}x · ${preset.mobile ? '모바일' : '데스크톱'}`}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    aria-label={`${preset.name} 프리셋 삭제`}
                    onClick={() =>
                      void onCommand('preset-delete', preset.id).then(() =>
                        onFeedback('사용자 정의 프리셋을 삭제했어요.'),
                      )
                    }
                    className="hover:border-transparent hover:bg-[var(--error-soft)] hover:text-[var(--error)]"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </li>
              ))
            )}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}
