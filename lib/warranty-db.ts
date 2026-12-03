// PRD-v2-warranty.md must 1·11장 — 하자보증·품질보증서 대장을 저장소(Supabase warranties 표)에서 읽고 쓴다. 서버 전용.
// 청사 번호는 항상 부르는 쪽(접속 정보)이 넘겨 준다. 요청 내용에 담긴 청사 번호는 쓰지 않는다.

import "server-only";
import { getDb } from "./db";
import { TEST_OFFICE } from "./offices";
import { isWarrantyKind, type ClaimDecision, type ClaimView, type ValidWarranty, type WarrantyView } from "./warranty";

const COLUMNS =
  "id, office_id, kind, title, trade, building, floor, part, contractor, contractor_phone, completed_on, years, expires_on, bond_amount, bond_expires_on, coverage";

type Row = {
  id: number;
  office_id: number;
  kind: string;
  title: string;
  trade: string;
  building: string;
  floor: string;
  part: string;
  contractor: string;
  contractor_phone: string;
  completed_on: string;
  years: number;
  expires_on: string;
  bond_amount: number | null;
  bond_expires_on: string | null;
  coverage: string;
};

function toView(r: Row): WarrantyView {
  return {
    id: r.id,
    officeId: r.office_id,
    kind: isWarrantyKind(r.kind) ? r.kind : "defect",
    title: r.title,
    trade: r.trade,
    building: r.building,
    floor: r.floor,
    part: r.part,
    contractor: r.contractor,
    contractorPhone: r.contractor_phone,
    completedOn: r.completed_on,
    years: r.years,
    expiresOn: r.expires_on,
    bondAmount: r.bond_amount === null ? null : Number(r.bond_amount),
    bondExpiresOn: r.bond_expires_on,
    coverage: r.coverage ?? "",
  };
}

function toRow(v: ValidWarranty) {
  return {
    kind: v.kind,
    title: v.title,
    trade: v.trade,
    building: v.building,
    floor: v.floor,
    part: v.part,
    contractor: v.contractor,
    contractor_phone: v.contractorPhone,
    completed_on: v.completedOn,
    years: v.years,
    expires_on: v.expiresOn,
    bond_amount: v.bondAmount,
    bond_expires_on: v.bondExpiresOn,
    coverage: v.coverage,
  };
}

/** 보증 목록을 읽는다. officeId 가 null 이면 13곳 전체 (부서용) */
export async function fetchWarranties(officeId: number | null): Promise<WarrantyView[]> {
  let query = getDb().from("warranties").select(COLUMNS).order("expires_on", { ascending: true }).limit(2000);
  // 부서용(13곳 전체)에는 테스트청사 자료를 섞지 않는다
  query = officeId !== null ? query.eq("office_id", officeId) : query.neq("office_id", TEST_OFFICE.id);
  const { data, error } = await query;
  if (error) {
    console.error("[warranty] 목록 읽기 실패:", error.code);
    throw new Error("warranty_read_failed");
  }
  return (data as Row[]).map(toView);
}

/** 내 청사에 보증 1건을 새로 넣는다 */
export async function insertWarranty(officeId: number, v: ValidWarranty): Promise<number> {
  const { data, error } = await getDb()
    .from("warranties")
    .insert({ office_id: officeId, ...toRow(v) })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[warranty] 저장 실패:", error?.code);
    throw new Error("warranty_write_failed");
  }
  return data.id as number;
}

/** 내 청사의 보증 1건을 고친다. 다른 청사의 것이면 고치지 않고 false */
export async function updateWarranty(officeId: number, id: number, v: ValidWarranty): Promise<boolean> {
  const { data, error } = await getDb()
    .from("warranties")
    .update({ ...toRow(v), updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("office_id", officeId)
    .select("id");
  if (error) {
    console.error("[warranty] 수정 실패:", error.code);
    throw new Error("warranty_write_failed");
  }
  return (data ?? []).length === 1;
}

/** 내 청사의 보증 1건을 지운다. 다른 청사의 것이면 지우지 않고 false */
export async function deleteWarranty(officeId: number, id: number): Promise<boolean> {
  const { data, error } = await getDb().from("warranties").delete().eq("id", id).eq("office_id", officeId).select("id");
  if (error) {
    console.error("[warranty] 삭제 실패:", error.code);
    throw new Error("warranty_write_failed");
  }
  return (data ?? []).length === 1;
}

// ── 하자 청구 기록 (must 2) ─────────────────────────────────────

const CLAIM_COLUMNS = "id, office_id, warranty_id, week_start, task_title, amount, decision, decided_at";

type ClaimRow = {
  id: number;
  office_id: number;
  warranty_id: number;
  week_start: string;
  task_title: string;
  amount: number | null;
  decision: ClaimDecision;
  decided_at: string;
};

const toClaim = (r: ClaimRow): ClaimView => ({
  id: r.id,
  officeId: r.office_id,
  warrantyId: r.warranty_id,
  weekStart: r.week_start,
  taskTitle: r.task_title,
  amount: r.amount === null ? null : Number(r.amount),
  decision: r.decision,
  decidedAt: r.decided_at,
});

/** 청구 기록을 읽는다. officeId 가 null 이면 13곳 전체, since(YYYY-MM-DD)부터의 주차만 */
export async function fetchClaims(officeId: number | null, since: string): Promise<ClaimView[]> {
  let query = getDb()
    .from("warranty_claims")
    .select(CLAIM_COLUMNS)
    .gte("week_start", since)
    .order("week_start", { ascending: false })
    .limit(5000);
  query = officeId !== null ? query.eq("office_id", officeId) : query.neq("office_id", TEST_OFFICE.id);
  const { data, error } = await query;
  if (error) {
    console.error("[warranty] 청구 기록 읽기 실패:", error.code);
    throw new Error("claim_read_failed");
  }
  return (data as ClaimRow[]).map(toClaim);
}

/**
 * 이번 주 보수 작업에 대한 결정을 남긴다 (같은 주·작업명·보증 건이면 덮어쓴다).
 * 보증 건이 내 청사의 것이 아니면 null.
 */
export async function upsertClaim(
  officeId: number,
  c: { warrantyId: number; weekStart: string; taskTitle: string; amount: number | null; decision: ClaimDecision },
): Promise<ClaimView | null> {
  const db = getDb();
  const { data: own, error: ownError } = await db
    .from("warranties")
    .select("id")
    .eq("id", c.warrantyId)
    .eq("office_id", officeId)
    .maybeSingle();
  if (ownError) {
    console.error("[warranty] 청구 대상 확인 실패:", ownError.code);
    throw new Error("claim_write_failed");
  }
  if (!own) return null;

  const { data, error } = await db
    .from("warranty_claims")
    .upsert(
      {
        office_id: officeId,
        warranty_id: c.warrantyId,
        week_start: c.weekStart,
        task_title: c.taskTitle,
        amount: c.amount,
        decision: c.decision,
        decided_at: new Date().toISOString(),
      },
      { onConflict: "office_id,warranty_id,week_start,task_title" },
    )
    .select(CLAIM_COLUMNS)
    .single();
  if (error || !data) {
    console.error("[warranty] 청구 기록 저장 실패:", error?.code);
    throw new Error("claim_write_failed");
  }
  return toClaim(data as ClaimRow);
}

/** 내 청사의 청구 기록 결정을 바꾼다 (예: 청구함 → 청구 거절됨). 다른 청사의 것이면 null */
export async function updateClaimDecision(officeId: number, id: number, decision: ClaimDecision): Promise<ClaimView | null> {
  const { data, error } = await getDb()
    .from("warranty_claims")
    .update({ decision, decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("office_id", officeId)
    .select(CLAIM_COLUMNS);
  if (error) {
    console.error("[warranty] 청구 기록 수정 실패:", error.code);
    throw new Error("claim_write_failed");
  }
  const rows = (data ?? []) as ClaimRow[];
  return rows.length === 1 ? toClaim(rows[0]) : null;
}

/** 부서용 엑셀 일괄 등록: 여러 청사의 보증 건을 한 번에 넣는다 (한 번의 insert 라 전부 되거나 전부 안 된다) */
export async function insertWarranties(rows: readonly { officeId: number; value: ValidWarranty }[]): Promise<number> {
  const { data, error } = await getDb()
    .from("warranties")
    .insert(rows.map((r) => ({ office_id: r.officeId, ...toRow(r.value) })))
    .select("id");
  if (error) {
    console.error("[warranty] 일괄 등록 실패:", error.code);
    throw new Error("warranty_write_failed");
  }
  return (data ?? []).length;
}
