// 청사별 호출 횟수 제한 (AI 를 부르는 API 가 함께 쓴다).
// 서버 인스턴스마다 메모리에서 따로 세는 "대략적인" 제한이다.
// 동시 요청을 막기 위해 "먼저 기록한 뒤 판단"한다 (CLAUDE.md 3장).

/** windowMs 동안 limit 번까지 허용하는 검사 함수를 만든다. 허용이면 true */
export function createRateLimiter(windowMs: number, limit: number): (officeId: number) => boolean {
  const calls = new Map<number, number[]>();
  return (officeId) => {
    const now = Date.now();
    const recent = [...(calls.get(officeId) ?? []).filter((t) => now - t < windowMs), now];
    calls.set(officeId, recent);
    return recent.length <= limit;
  };
}
