// PRD-v2-warranty.md must 1 — 하자보증 대장 저장 API (관리소장, 자기 청사만)
//
// POST   /api/warranty  { input }          → 새로 등록
// PUT    /api/warranty  { id, input }      → 고치기
// DELETE /api/warranty  { id }             → 지우기
//
//  1) 맨 앞에서 출처·Content-Type 을 확인한다 (CLAUDE.md 3장, lib/request-guard.ts)
//  2) 청사는 요청 내용이 아니라 접속 정보(쿠키)에서만 정한다. 고치기·지우기도 내 청사의 것만 된다.
//  3) 입력 검사와 만료일 계산은 화면과 같은 lib/warranty.ts 규칙을 쓴다.

import { z } from "zod";
import { rejectUntrusted } from "@/lib/request-guard";
import { getSessionOfficeId } from "@/lib/session";
import { validateWarranty, type WarrantyResponse } from "@/lib/warranty";
import { deleteWarranty, insertWarranty, updateWarranty } from "@/lib/warranty-db";

function reply(body: WarrantyResponse, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const inputShape = z.object({
  title: z.string(),
  trade: z.string(),
  building: z.string(),
  floor: z.string(),
  part: z.string(),
  contractor: z.string(),
  contractorPhone: z.string(),
  completedOn: z.string(),
  years: z.string(),
  bondAmount: z.string(),
  bondExpiresOn: z.string(),
});
const idShape = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** 공통 앞부분: 출처 확인 → 청사 확인 → 본문 읽기 */
async function begin(request: Request): Promise<{ officeId: number; json: unknown } | Response> {
  const untrusted = rejectUntrusted(request, { json: true });
  if (untrusted) return untrusted;
  const officeId = await getSessionOfficeId();
  if (officeId === null) {
    return reply({ ok: false, code: "unauthorized", message: "사업장 접속 코드로 다시 입장해 주세요." }, 401);
  }
  try {
    return { officeId, json: await request.json() };
  } catch {
    return reply({ ok: false, code: "invalid", message: "보낸 내용을 읽을 수 없습니다." }, 400);
  }
}

const shapeError = () => reply({ ok: false, code: "invalid", message: "보낸 내용의 모양이 올바르지 않습니다." }, 400);
const serverError = () => reply({ ok: false, code: "server_error", message: "저장하지 못했습니다. 잠시 후 다시 시도해 주세요." }, 500);
const notFound = () => reply({ ok: false, code: "not_found", message: "해당 보증 건을 찾을 수 없습니다. 화면을 새로고침해 주세요." }, 404);

export async function POST(request: Request) {
  const started = await begin(request);
  if (started instanceof Response) return started;
  const body = z.object({ input: inputShape }).safeParse(started.json);
  if (!body.success) return shapeError();

  const v = validateWarranty(body.data.input);
  if (!v.ok) return reply({ ok: false, code: "invalid", message: "입력을 확인해 주세요.", errors: v.errors }, 400);
  try {
    return reply({ ok: true, id: await insertWarranty(started.officeId, v.value) }, 200);
  } catch {
    return serverError();
  }
}

export async function PUT(request: Request) {
  const started = await begin(request);
  if (started instanceof Response) return started;
  const body = z.object({ id: idShape, input: inputShape }).safeParse(started.json);
  if (!body.success) return shapeError();

  const v = validateWarranty(body.data.input);
  if (!v.ok) return reply({ ok: false, code: "invalid", message: "입력을 확인해 주세요.", errors: v.errors }, 400);
  try {
    return (await updateWarranty(started.officeId, body.data.id, v.value)) ? reply({ ok: true }, 200) : notFound();
  } catch {
    return serverError();
  }
}

export async function DELETE(request: Request) {
  const started = await begin(request);
  if (started instanceof Response) return started;
  const body = z.object({ id: idShape }).safeParse(started.json);
  if (!body.success) return shapeError();
  try {
    return (await deleteWarranty(started.officeId, body.data.id)) ? reply({ ok: true }, 200) : notFound();
  } catch {
    return serverError();
  }
}
