// PRD-v2-warranty.md must 2 — 하자 청구 기록 API (관리소장, 자기 청사만)
//
// POST /api/warranty/claims { warrantyId, taskTitle, amount, decision: "claimed" | "not_applicable" }
//      → 이번 주(서버 시계 기준) 보수 작업에 대한 결정을 남긴다. 같은 주·작업명·보증 건이면 덮어쓴다.
// PUT  /api/warranty/claims { id, decision: "claimed" | "not_applicable" | "rejected" }
//      → 지난 결정을 바꾼다 (예: 업체가 청구를 거절함 → 아낀 예산에서 뺀다)
//
// 결재·승인은 하지 않고 기록만 한다 (PRD 6장 비범위). 청사는 접속 정보에서만 정한다.

import { z } from "zod";
import { amountTextToNumber } from "@/lib/amount";
import { rejectUntrusted } from "@/lib/request-guard";
import { TITLE_MAX } from "@/lib/schema";
import { getSessionOfficeId } from "@/lib/session";
import type { ClaimResponse } from "@/lib/warranty";
import { updateClaimDecision, upsertClaim } from "@/lib/warranty-db";
import { getWeekStart } from "@/lib/week";

function reply(body: ClaimResponse, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

const postBody = z.object({
  warrantyId: id,
  taskTitle: z.string().trim().min(1).max(TITLE_MAX),
  // 화면의 금액 칸 글자 그대로 ("1,500,000" 또는 빈칸). 잘못된 값이면 금액 없이 남긴다
  amount: z.string().max(30),
  decision: z.enum(["claimed", "not_applicable"]),
});

const putBody = z.object({ id, decision: z.enum(["claimed", "not_applicable", "rejected"]) });

async function begin(request: Request): Promise<{ officeId: number; json: unknown } | Response> {
  const untrusted = rejectUntrusted(request, { json: true });
  if (untrusted) return untrusted;
  const officeId = await getSessionOfficeId();
  if (officeId === null) return reply({ ok: false, code: "unauthorized", message: "사업장 접속 코드로 다시 입장해 주세요." }, 401);
  try {
    return { officeId, json: await request.json() };
  } catch {
    return reply({ ok: false, code: "invalid", message: "보낸 내용을 읽을 수 없습니다." }, 400);
  }
}

const shapeError = () => reply({ ok: false, code: "invalid", message: "보낸 내용의 모양이 올바르지 않습니다." }, 400);
const serverError = () => reply({ ok: false, code: "server_error", message: "기록하지 못했습니다. 잠시 후 다시 시도해 주세요." }, 500);
const notFound = () => reply({ ok: false, code: "not_found", message: "해당 보증 건을 찾을 수 없습니다. 화면을 새로고침해 주세요." }, 404);

export async function POST(request: Request) {
  const started = await begin(request);
  if (started instanceof Response) return started;
  const body = postBody.safeParse(started.json);
  if (!body.success) return shapeError();
  try {
    const claim = await upsertClaim(started.officeId, {
      warrantyId: body.data.warrantyId,
      weekStart: getWeekStart(new Date()),
      taskTitle: body.data.taskTitle,
      amount: amountTextToNumber(body.data.amount),
      decision: body.data.decision,
    });
    return claim ? reply({ ok: true, claim }, 200) : notFound();
  } catch {
    return serverError();
  }
}

export async function PUT(request: Request) {
  const started = await begin(request);
  if (started instanceof Response) return started;
  const body = putBody.safeParse(started.json);
  if (!body.success) return shapeError();
  try {
    const claim = await updateClaimDecision(started.officeId, body.data.id, body.data.decision);
    return claim ? reply({ ok: true, claim }, 200) : notFound();
  } catch {
    return serverError();
  }
}
