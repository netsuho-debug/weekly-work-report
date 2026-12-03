// PRD-v2-warranty.md must 1 — 하자보증 대장: 공종 목록·기본 보증기간·입력 검사·만료 계산
// 화면(브라우저)과 서버가 같은 규칙을 쓰도록 이 파일 하나에 모은다. (server-only 아님)
//
// 기본 보증기간은 PRD 9장 표(2026-12-02 조사)를 따른다. 계약서에 다른 기간이 있으면 화면에서 고쳐 쓴다.
// 2차 자료로만 확인한 공종(전기·정보통신)은 이름 옆에 표시하지 않고, PRD 표에서 원문 대조가 필요하다고 적어 두었다.

import { z } from "zod";
import { formatNumberWithComma } from "./amount";

/** 공종 1개: 화면에 보이는 이름, 근거 법령, 기본 보증기간(년). 기간이 null 이면 직접 입력 */
export type Trade = {
  readonly code: string;
  readonly group: string;
  readonly label: string;
  readonly law: string;
  readonly years: number | null;
};

const BUILD = "건설산업기본법 시행령 별표4";
const FIRE = "소방시설공사업법 시행령 제6조";
const ELEC = "전기공사업법 시행령 별표3의2";
const TELE = "정보통신공사업법 시행령 제37조";

/** 공종 목록 (고르는 순서대로). code 는 저장소에 들어가므로 바꾸지 않는다 */
export const TRADES: readonly Trade[] = [
  { code: "waterproof", group: "건축", label: "방수", law: BUILD, years: 3 },
  { code: "roof", group: "건축", label: "지붕", law: BUILD, years: 3 },
  { code: "paint", group: "건축", label: "도장", law: BUILD, years: 1 },
  { code: "window", group: "건축", label: "창호설치", law: BUILD, years: 1 },
  { code: "plaster_tile", group: "건축", label: "미장·타일", law: BUILD, years: 1 },
  { code: "interior", group: "건축", label: "실내건축", law: BUILD, years: 1 },
  { code: "masonry", group: "건축", label: "석공사·조적", law: BUILD, years: 2 },
  { code: "metal", group: "건축", label: "철물(철골 제외)", law: BUILD, years: 2 },
  { code: "sheet_metal", group: "건축", label: "판금", law: BUILD, years: 1 },
  { code: "rc", group: "건축", label: "철근콘크리트·콘크리트 포장", law: BUILD, years: 3 },
  { code: "structure_major", group: "건축", label: "구조 — 대형공공성 건축물 기둥·내력벽", law: BUILD, years: 10 },
  { code: "structure", group: "건축", label: "구조 — 건축물 구조상 주요부분", law: BUILD, years: 5 },
  { code: "building_etc", group: "건축", label: "건축 기타부분", law: BUILD, years: 1 },
  { code: "assembly", group: "건축", label: "건축물조립", law: BUILD, years: 1 },
  { code: "mech", group: "기계설비", label: "급배수·냉난방·환기·공조·자동제어·가스·배연", law: BUILD, years: 2 },
  { code: "elevator", group: "기계설비", label: "승강기·인양기기", law: BUILD, years: 3 },
  { code: "boiler", group: "기계설비", label: "보일러 설치", law: BUILD, years: 1 },
  { code: "building_equip", group: "기계설비", label: "그 밖의 건물내 설비", law: BUILD, years: 1 },
  { code: "earth", group: "토목·조경", label: "토공", law: BUILD, years: 2 },
  { code: "asphalt", group: "토목·조경", label: "아스팔트 포장", law: BUILD, years: 2 },
  { code: "landscape", group: "토목·조경", label: "조경시설물·조경식재", law: BUILD, years: 2 },
  { code: "water_pipe", group: "토목·조경", label: "상·하수도 관로 매설·기기설치", law: BUILD, years: 3 },
  { code: "fire_suppress", group: "소방", label: "소화·스프링클러·자동화재탐지 등", law: FIRE, years: 3 },
  { code: "fire_alarm", group: "소방", label: "비상경보·비상방송·피난기구·유도등·비상조명", law: FIRE, years: 2 },
  { code: "elec_building", group: "전기", label: "건축물 전기설비", law: ELEC, years: 1 },
  { code: "elec_substation", group: "전기", label: "변전설비", law: ELEC, years: 3 },
  // 발전설비(태양광 발전장치 등): PRD 9장 전기 표. 2026-12-03 태양광 보증서(3년)가 "건축물 전기설비(1년)"로 잘못 잡혀 추가
  { code: "elec_power_gen", group: "전기", label: "발전설비(태양광 등) — 철근콘크리트·철골구조부 외", law: ELEC, years: 3 },
  { code: "elec_power_gen_structure", group: "전기", label: "발전설비 — 철근콘크리트·철골구조부", law: ELEC, years: 7 },
  { code: "elec_etc", group: "전기", label: "그 밖의 전기설비", law: ELEC, years: 1 },
  { code: "telecom_building", group: "정보통신", label: "구내 통신·방송·CCTV 등", law: TELE, years: 1 },
  { code: "telecom_major", group: "정보통신", label: "사업용 케이블·관로·철탑·교환기 등", law: TELE, years: 3 },
  { code: "other", group: "기타", label: "기타 (기간 직접 입력)", law: "계약서", years: null },
];

const TRADE_BY_CODE = new Map(TRADES.map((t) => [t.code, t]));
export const TRADE_CODES = TRADES.map((t) => t.code) as [string, ...string[]];

export function getTrade(code: string): Trade | undefined {
  return TRADE_BY_CODE.get(code);
}

/** AI 가 고를 수 있는 공종 코드 ("기타"는 사람이 직접 고른다). 보증서 읽기·공종 추정이 함께 쓴다 */
export const AI_TRADE_CODES: readonly string[] = TRADES.filter((t) => t.code !== "other").map((t) => t.code);

/** AI 에게 보여 줄 공종 목록 글 ("코드: 묶음 - 이름" 한 줄씩) */
export const AI_TRADE_LIST: string = TRADES.filter((t) => t.code !== "other")
  .map((t) => `${t.code}: ${t.group} - ${t.label}`)
  .join("\n");

/** 보증서 사진·PDF 올리기 크기 한도 (화면과 서버가 같은 값을 쓴다. Vercel 요청 한도 4.5MB 안) */
export const SCAN_MAX_BYTES = 4 * 1024 * 1024;

/** 공종 묶음 순서 (선택 상자에서 묶어 보여 준다) */
export const TRADE_GROUPS: readonly string[] = [...new Set(TRADES.map((t) => t.group))];

/** 만료 임박 기준: 남은 날이 이 값 이하면 "만료 임박" (PRD 9장 6번) */
export const EXPIRING_DAYS = 90;

/** 보증 상태: 보증 중 / 만료 임박 / 만료 */
export type WarrantyStatus = "active" | "expiring" | "expired";

export const STATUS_LABEL: Record<WarrantyStatus, string> = {
  active: "보증 중",
  expiring: "만료 임박",
  expired: "만료",
};

// ── 날짜 ("YYYY-MM-DD" 글자로만 다룬다. 시간대 혼동을 막으려고 UTC 기준으로 계산한다) ──────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 실제로 있는 날짜인지 (2026-02-30 같은 날은 거절) */
export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** 한국 시간 기준 오늘 날짜 "YYYY-MM-DD" */
export function todayKst(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

/**
 * 만료일 = 준공일 + 보증기간(년). 2월 29일 준공인데 만료 해가 윤년이 아니면 2월 28일로 한다.
 * (준공일과 같은 날짜를 만료일로 본다 — 계약서에 다른 정함이 있으면 그 기간을 넣어 맞춘다)
 */
export function addYears(date: string, years: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y + years, m - 1, d));
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0); // 2/29 → 2/28
  return target.toISOString().slice(0, 10);
}

/** 오늘부터 만료일까지 남은 날 (지났으면 음수) */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function statusOf(expiresOn: string, today: string): WarrantyStatus {
  const left = daysUntil(expiresOn, today);
  return left < 0 ? "expired" : left <= EXPIRING_DAYS ? "expiring" : "active";
}

// ── 보증 종류 (PRD 11장: 품질보증서 확장) ─────────────────────────

/** defect = 하자보수보증(보증기관 증권·법정 기간) / quality = 품질보증서(제조·시공사 발급, 보증서에 적힌 기간) */
export type WarrantyKind = "defect" | "quality";
export const WARRANTY_KINDS: readonly WarrantyKind[] = ["defect", "quality"];

export const KIND_LABEL: Record<WarrantyKind, string> = {
  defect: "하자보수보증",
  quality: "품질보증서",
};

/** 종류별 최대 보증기간(년). 품질보증은 방수재 10년·태양광 모듈 25년처럼 길 수 있다 */
export const MAX_YEARS: Record<WarrantyKind, number> = { defect: 10, quality: 30 };

/** 종류마다 입력 칸 이름이 다르다 (같은 칸을 이름만 바꿔 쓴다) */
export const KIND_TEXT: Record<WarrantyKind, { title: string; contractor: string; start: string; startShort: string }> = {
  defect: { title: "공사명", contractor: "시공업체", start: "준공일", startShort: "준공" },
  quality: { title: "제품·공사명", contractor: "보증 발급사", start: "보증 시작일", startShort: "시작" },
};

export const isWarrantyKind = (v: string): v is WarrantyKind => (WARRANTY_KINDS as readonly string[]).includes(v);

// ── 입력 검사 ─────────────────────────────────────────────────────

export const TITLE_MAX = 100;
export const LOCATION_MAX = 30;
export const CONTRACTOR_MAX = 50;
export const COVERAGE_MAX = 200;

/** 화면 입력 칸에 적힌 값 (전부 글자) */
export type WarrantyInput = {
  kind: string;
  title: string;
  trade: string;
  building: string;
  floor: string;
  part: string;
  contractor: string;
  contractorPhone: string;
  completedOn: string;
  years: string;
  bondAmount: string;
  bondExpiresOn: string;
  coverage: string;
};

export type WarrantyField = keyof WarrantyInput;

export const EMPTY_INPUT: WarrantyInput = {
  kind: "defect",
  title: "",
  trade: "",
  building: "",
  floor: "",
  part: "",
  contractor: "",
  contractorPhone: "",
  completedOn: "",
  years: "",
  bondAmount: "",
  bondExpiresOn: "",
  coverage: "",
};

/** 검사를 통과한 보증 1건 (저장소에 넣는 모양) */
export type ValidWarranty = {
  kind: WarrantyKind;
  title: string;
  trade: string;
  building: string;
  floor: string;
  part: string;
  contractor: string;
  contractorPhone: string;
  completedOn: string;
  years: number;
  expiresOn: string;
  bondAmount: number | null;
  bondExpiresOn: string | null;
  coverage: string;
};

const optionalText = (max: number) => z.string().trim().max(max, `${max}자 이내로 입력해 주세요.`);

const dateText = (message: string) =>
  z
    .string()
    .trim()
    .refine((v) => isValidDate(v), message);

export const warrantyInputSchema = z
  .object({
    kind: z.enum(["defect", "quality"], { message: "보증 종류를 골라 주세요." }),
    title: z.string().trim().min(1, "공사명(제품명)을 입력해 주세요.").max(TITLE_MAX, `공사명은 ${TITLE_MAX}자 이내로 입력해 주세요.`),
    trade: z.enum(TRADE_CODES, { message: "공종을 골라 주세요." }),
    building: optionalText(LOCATION_MAX),
    floor: optionalText(LOCATION_MAX),
    part: optionalText(LOCATION_MAX),
    contractor: optionalText(CONTRACTOR_MAX),
    // 업체 대표번호만 받는다 (숫자·하이픈·괄호·공백). 개인 휴대폰은 받지 않도록 화면에서 안내한다.
    contractorPhone: z
      .string()
      .trim()
      .max(20, "연락처는 20자 이내로 입력해 주세요.")
      .refine((v) => v === "" || /^[\d\-() ]+$/.test(v), "연락처는 숫자와 하이픈(-)만 입력해 주세요."),
    completedOn: dateText("준공일을 골라 주세요."),
    // 종류별 상한(하자 10년·품질 30년)은 아래 superRefine 에서 본다
    years: z
      .string()
      .trim()
      .refine((v) => /^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_YEARS.quality, "보증기간은 1년 이상 숫자로 입력해 주세요."),
    bondAmount: z
      .string()
      .refine((v) => {
        const t = v.replace(/[,\s]/g, "");
        return t === "" || (/^\d+$/.test(t) && Number.isSafeInteger(Number(t)));
      }, "보증금은 0 이상의 숫자만 입력해 주세요."),
    bondExpiresOn: z.string().trim().refine((v) => v === "" || isValidDate(v), "보증증권 만료일을 날짜로 골라 주세요."),
    coverage: optionalText(COVERAGE_MAX),
  })
  .superRefine((v, ctx) => {
    const max = MAX_YEARS[v.kind];
    if (/^\d{1,2}$/.test(v.years) && Number(v.years) > max) {
      ctx.addIssue({ code: "custom", path: ["years"], message: `${KIND_LABEL[v.kind]} 보증기간은 1~${max}년 사이로 입력해 주세요.` });
    }
  })
  .transform(
    (v): ValidWarranty => {
      const bond = v.bondAmount.replace(/[,\s]/g, "");
      const years = Number(v.years);
      // 품질보증서에는 보증금·증권이 없다 → 저장하지 않는다
      const isQuality = v.kind === "quality";
      return {
        kind: v.kind,
        title: v.title,
        trade: v.trade,
        building: v.building,
        floor: v.floor,
        part: v.part,
        contractor: v.contractor,
        contractorPhone: v.contractorPhone,
        completedOn: v.completedOn,
        years,
        expiresOn: addYears(v.completedOn, years),
        bondAmount: isQuality || bond === "" ? null : Number(bond),
        bondExpiresOn: isQuality || v.bondExpiresOn === "" ? null : v.bondExpiresOn,
        coverage: v.coverage,
      };
    },
  );

export type WarrantyErrors = Partial<Record<WarrantyField, string>>;

// ── 하자 청구 기록 (must 2) ─────────────────────────────────────

/** 청구함 / 해당 없음 / 청구 거절(업체가 응하지 않음 → 아낀 예산에서 뺌) */
export type ClaimDecision = "claimed" | "not_applicable" | "rejected";

export const CLAIM_LABEL: Record<ClaimDecision, string> = {
  claimed: "청구함",
  not_applicable: "해당 없음",
  rejected: "청구 거절됨",
};

export type ClaimView = {
  id: number;
  officeId: number;
  warrantyId: number;
  weekStart: string;
  taskTitle: string;
  amount: number | null;
  decision: ClaimDecision;
  decidedAt: string;
};

/** 아낀 예산 = "청구함"으로 남은 기록의 작업 금액 합계 (거절·해당 없음·금액 미정은 빼고) */
export function savedBudget(claims: readonly ClaimView[]): { amount: number; count: number } {
  const claimed = claims.filter((c) => c.decision === "claimed" && c.amount !== null);
  return { amount: claimed.reduce((s, c) => s + (c.amount ?? 0), 0), count: claimed.length };
}

/** 하자 청구 API(/api/warranty/claims) 응답 */
export type ClaimResponse =
  | { ok: true; claim: ClaimView }
  | { ok: false; code: "unauthorized" | "invalid" | "not_found" | "server_error" | "forbidden"; message: string };

/** 저장 API(/api/warranty) 응답 */
export type WarrantyResponse =
  | { ok: true; id?: number }
  | { ok: false; code: "unauthorized" | "invalid" | "not_found" | "server_error" | "forbidden"; message: string; errors?: WarrantyErrors };

/** 입력값 검사. 오류가 있으면 칸별 첫 오류 문구를 돌려준다 */
export function validateWarranty(input: WarrantyInput): { ok: true; value: ValidWarranty } | { ok: false; errors: WarrantyErrors } {
  const result = warrantyInputSchema.safeParse(input);
  if (result.success) return { ok: true, value: result.data };
  const errors: WarrantyErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !(field in errors)) errors[field as WarrantyField] = issue.message;
  }
  return { ok: false, errors };
}

// ── 화면에 보여 줄 보증 1건 ──────────────────────────────────────

export type WarrantyView = ValidWarranty & {
  id: number;
  officeId: number;
};

/** 저장된 보증 → 입력 칸 모양 (수정할 때 처음 값) */
export function toInput(w: WarrantyView): WarrantyInput {
  return {
    kind: w.kind,
    title: w.title,
    trade: w.trade,
    building: w.building,
    floor: w.floor,
    part: w.part,
    contractor: w.contractor,
    contractorPhone: w.contractorPhone,
    completedOn: w.completedOn,
    years: String(w.years),
    bondAmount: w.bondAmount === null ? "" : formatNumberWithComma(w.bondAmount),
    bondExpiresOn: w.bondExpiresOn ?? "",
    coverage: w.coverage,
  };
}

/** "본관 / 옥상 / 방수층" 처럼 위치를 한 줄로. 비었으면 "" */
export function locationText(w: Pick<ValidWarranty, "building" | "floor" | "part">): string {
  return [w.building, w.floor, w.part].filter((s) => s !== "").join(" / ");
}

/** 만료가 가까운 순: 보증 중·임박은 만료일 빠른 순, 이미 만료된 건은 맨 뒤(최근 만료 순) */
export function sortByExpiry<T extends Pick<ValidWarranty, "expiresOn">>(list: readonly T[], today: string): T[] {
  return [...list].sort((a, b) => {
    const ea = a.expiresOn < today;
    const eb = b.expiresOn < today;
    if (ea !== eb) return ea ? 1 : -1;
    return ea ? b.expiresOn.localeCompare(a.expiresOn) : a.expiresOn.localeCompare(b.expiresOn);
  });
}
