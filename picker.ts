export type PickField = {
  kind: 'id' | 'name' | 'label' | 'placeholder';
  key: string;
  tag: 'input' | 'textarea';
};

const fieldKinds = new Set(['id', 'name', 'label', 'placeholder']);
const plainTags = new Set(['input', 'textarea']);

export function parsePickField(value: unknown): PickField | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, key, tag } = value as Partial<PickField>;
  if (typeof kind !== 'string' || !fieldKinds.has(kind) || typeof tag !== 'string' || !plainTags.has(tag) ||
      typeof key !== 'string' || !key.trim() || key.length > 200 || /[\u0000-\u001F\u007F]/.test(key)) return;
  return { kind, key, tag };
}

function pickPageKey(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return;
    // Hash routers can expose different forms at the same pathname.
    return url.href;
  } catch { return; }
}

export function samePickPage(a: string, b: string): boolean {
  const source = pickPageKey(a);
  return source !== undefined && source === pickPageKey(b);
}

export function validPickValue(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2048 && !value.includes('\u0000');
}
