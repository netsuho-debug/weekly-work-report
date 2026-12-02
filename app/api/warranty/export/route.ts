// PRD-v2-warranty.md 개발 단위 6 — 하자보증 엑셀 내려받기 (부서용)
// GET /api/warranty/export            → 13곳 하자보증 현황 (보증 1건당 1행, 만료가 가까운 순)
// GET /api/warranty/export?template=1 → 일괄 등록 양식

import { isDeptSession } from "@/lib/session";
import { sortByExpiry, todayKst } from "@/lib/warranty";
import { fetchWarranties } from "@/lib/warranty-db";
import { buildImportTemplate, buildWarrantyWorkbook } from "@/lib/warranty-excel";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function file(buffer: Buffer, asciiName: string, koreanName: string) {
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(koreanName)}`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  if (!(await isDeptSession())) {
    return Response.json({ ok: false, message: "부서용 접속 코드로 입장해 주세요." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  try {
    if (new URL(request.url).searchParams.get("template") === "1") {
      return file(await buildImportTemplate(), "warranty-import-template.xlsx", "하자보증_일괄등록_양식.xlsx");
    }
    const today = todayKst();
    const list = sortByExpiry(await fetchWarranties(null), today);
    return file(await buildWarrantyWorkbook(list, today), `warranty_${today}.xlsx`, `하자보증현황_${today}.xlsx`);
  } catch (error) {
    console.error("[GET /api/warranty/export] 엑셀 만들기 실패:", error instanceof Error ? error.message : "알 수 없는 오류");
    return Response.json(
      { ok: false, message: "엑셀 파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
