export type PageScheme = 'auto' | 'light' | 'dark';

export function isPageScheme(value: unknown): value is PageScheme {
  return value === 'auto' || value === 'light' || value === 'dark';
}
