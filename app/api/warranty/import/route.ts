// PRD-v2-warranty.md 개발 단위 6 — 하자보증 엑셀 일괄 등록 (부서용)
// POST /api/warranty/import (multipart/form-data, file=<양식에 작성한 .xlsx>)
//  - 부서용 코드로 들어온 사람만. 출처를 확인하고(CSRF), 파일 크기·줄 수를 제한한다.
//  - 한 줄이라도 틀리면 아무것도 넣지 않고 틀린 줄을 알려 준다 (전부 아니면 전무).

import { rejectUntrusted } from "@/lib/request-guard";
import { isDeptSession } from "@/lib/session";
import { insertWarranties } from "@/lib/warranty-db";
import { parseImportFile } from "@/lib/warranty-excel";

const MAX_BYTES = 2 * 1024 * 1024;

type ImportResponse = { ok: true; count: number } | { ok: false; message: string; errors?: string[] };

function reply(body: ImportResponse, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const untrusted = rejectUntrusted(request, { json: false });
  if (untrusted) return untrusted;
  if (!(await isDeptSession())) return reply({ ok: false, message: "부서용 접속 코드로 입장해 주세요." }, 401);

  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return reply({ ok: false, message: "파일을 올려 주세요." }, 400);
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) {
    return reply({ ok: false, message: "파일이 너무 큽니다 (2MB까지)." }, 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return reply({ ok: false, message: "올린 파일을 읽을 수 없습니다." }, 400);
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return reply({ ok: false, message: "파일을 골라 주세요." }, 400);
  if (file.size > MAX_BYTES) return reply({ ok: false, message: "파일이 너무 큽니다 (2MB까지)." }, 413);

  const parsed = await parseImportFile(await file.arrayBuffer());
  if (!parsed.ok) return reply({ ok: false, message: "등록하지 않았습니다. 아래 줄을 고친 뒤 다시 올려 주세요.", errors: parsed.errors }, 400);

  try {
    return reply({ ok: true, count: await insertWarranties(parsed.rows) }, 200);
  } catch {
    return reply({ ok: false, message: "저장하지 못했습니다. 잠시 후 다시 시도해 주세요." }, 500);
  }
}
