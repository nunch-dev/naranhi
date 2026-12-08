export type PageScheme = 'auto' | 'light' | 'dark';

export function isPageScheme(value: unknown): value is PageScheme {
  return value === 'auto' || value === 'light' || value === 'dark';
}

export const maxUserAgentLength = 512;
// 사용자 지정 User-Agent는 요청 헤더로 전달되므로 출력 가능한 ASCII 문자만 허용합니다.
// 양쪽 공백을 제거한 값(''은 오버라이드 해제)을 반환하며, 사용할 수 없으면 undefined를 반환합니다.
export function userAgentInput(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const userAgent = value.trim();
  return userAgent.length <= maxUserAgentLength && /^[\x20-\x7e]*$/.test(userAgent)
    ? userAgent
    : undefined;
}
