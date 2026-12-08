export type PageScheme = 'auto' | 'light' | 'dark';

export function isPageScheme(value: unknown): value is PageScheme {
  return value === 'auto' || value === 'light' || value === 'dark';
}

export const maxUserAgentLength = 512;
// A custom User-Agent becomes a request header, so accept printable ASCII only.
// Returns the trimmed value ('' clears the override) or undefined when unusable.
export function userAgentInput(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const userAgent = value.trim();
  return userAgent.length <= maxUserAgentLength && /^[\x20-\x7e]*$/.test(userAgent) ? userAgent : undefined;
}
