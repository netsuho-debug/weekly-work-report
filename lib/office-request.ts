// 관리소장(사업장 코드)용 JSON 쓰기 API 의 공통 앞부분 (서버 전용).
// 출처·Content-Type 확인 → 청사 확인 → 본문 읽기. 하자보증 대장(/api/warranty)·하자 청구(/api/warranty/claims)가 함께 쓴다.

import "server-only";
import { rejectUntrusted } from "./request-guard";
import { getSessionOfficeId } from "./session";

function fail(code: "unauthorized" | "invalid", message: string, status: number): Response {
  return Response.json({ ok: false, code, message }, { status, headers: { "Cache-Control": "no-store" } });
}

/** 통과하면 { officeId, json }, 막히면 그대로 돌려줄 응답(403·401·400) */
export async function beginOfficeJson(request: Request): Promise<{ officeId: number; json: unknown } | Response> {
  const untrusted = rejectUntrusted(request, { json: true });
  if (untrusted) return untrusted;
  const officeId = await getSessionOfficeId();
  if (officeId === null) return fail("unauthorized", "사업장 접속 코드로 다시 입장해 주세요.", 401);
  try {
    return { officeId, json: await request.json() };
  } catch {
    return fail("invalid", "보낸 내용을 읽을 수 없습니다.", 400);
  }
}
