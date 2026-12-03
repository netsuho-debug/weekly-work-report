// PRD-v2-warranty.md 개발 단위 6·11장 — 하자보증·품질보증서 엑셀: 현황 내려받기 · 일괄 등록 양식 · 일괄 등록 파일 읽기 (서버 전용)
// 일괄 등록은 1차 버전 이전에 끝난 공사(보증이 남은 것)를 한꺼번에 넣기 위한 부서용 기능이다 (PRD 9장 3·4번).

import "server-only";
import ExcelJS from "exceljs";
import { WON_FORMAT } from "./excel";
import { OFFICES, getOfficeById } from "./offices";
import {
  daysUntil,
  getTrade,
  KIND_LABEL,
  STATUS_LABEL,
  statusOf,
  TRADES,
  validateWarranty,
  type ValidWarranty,
  type WarrantyInput,
  type WarrantyKind,
  type WarrantyView,
} from "./warranty";

/** 일괄 등록 양식의 열 (순서 고정). * 는 반드시 채울 칸 */
export const IMPORT_HEADERS = [
  "사업장명*",
  "공사명*",
  "공종*",
  "동",
  "층",
  "부위",
  "시공업체",
  "업체 대표번호",
  "준공일*",
  "보증기간(년)",
  "하자보수보증금(원)",
  "보증증권 만료일",
  // PRD 11장(품질보증서) 때 끝에 붙인 열. 예전 12열 양식으로 올려도 받는다 (비우면 하자보수보증)
  "보증 종류",
  "보증 범위·조건",
] as const;

/** 예전(품질보증서 확장 전) 양식의 열 수 */
const LEGACY_HEADER_COUNT = 12;

/** 한 번에 올릴 수 있는 최대 줄 수 */
export const IMPORT_MAX_ROWS = 500;

function header(sheet: ExcelJS.Worksheet) {
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFEFEF" } };
}

/** 공종 목록 시트 (양식·현황 파일에 함께 넣는다) */
function addTradeSheet(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet("공종 목록");
  sheet.columns = [
    { header: "공종(이 이름을 그대로 적기)", key: "label", width: 44 },
    { header: "묶음", key: "group", width: 12 },
    { header: "기본 보증기간(년)", key: "years", width: 18 },
    { header: "근거 법령", key: "law", width: 34 },
  ];
  header(sheet);
  for (const t of TRADES) sheet.addRow({ label: t.label, group: t.group, years: t.years ?? "직접 입력", law: t.law });
}

/** 하자보증 현황 엑셀 (보증 1건당 1행, 만료가 가까운 순으로 넘겨받는다) */
export async function buildWarrantyWorkbook(list: readonly WarrantyView[], today: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`하자보증 ${today}`, { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "사업장명", key: "office", width: 14 },
    { header: "보증 종류", key: "kind", width: 13 },
    { header: "공사명(제품명)", key: "title", width: 32 },
    { header: "공종", key: "trade", width: 28 },
    { header: "동", key: "building", width: 10 },
    { header: "층", key: "floor", width: 10 },
    { header: "부위", key: "part", width: 12 },
    { header: "시공업체(발급사)", key: "contractor", width: 16 },
    { header: "업체 대표번호", key: "phone", width: 15 },
    { header: "준공일(보증 시작일)", key: "completed", width: 14 },
    { header: "보증기간(년)", key: "years", width: 12 },
    { header: "만료일", key: "expires", width: 12 },
    { header: "상태", key: "status", width: 10 },
    { header: "남은 일수", key: "left", width: 10 },
    { header: "하자보수보증금", key: "bond", width: 16 },
    { header: "보증증권 만료일", key: "bondExpires", width: 15 },
    { header: "보증 범위·조건", key: "coverage", width: 40 },
  ];
  header(sheet);
  for (const w of list) {
    const status = statusOf(w.expiresOn, today);
    const row = sheet.addRow({
      office: getOfficeById(w.officeId)?.name ?? "",
      kind: KIND_LABEL[w.kind],
      title: w.title,
      trade: getTrade(w.trade)?.label ?? w.trade,
      building: w.building,
      floor: w.floor,
      part: w.part,
      contractor: w.contractor,
      phone: w.contractorPhone,
      completed: w.completedOn,
      years: w.years,
      expires: w.expiresOn,
      status: STATUS_LABEL[status],
      left: status === "expired" ? "" : daysUntil(w.expiresOn, today),
      bond: w.bondAmount ?? "",
      bondExpires: w.bondExpiresOn ?? "",
      coverage: w.coverage,
    });
    if (w.bondAmount !== null) row.getCell("bond").numFmt = WON_FORMAT;
  }
  addTradeSheet(workbook);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** 일괄 등록 양식 (빈 표 + 예시 1줄 + 공종 목록) */
export async function buildImportTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("일괄 등록");
  sheet.columns = IMPORT_HEADERS.map((h) => ({ header: h, width: h.length < 6 ? 12 : 20 }));
  header(sheet);
  sheet.addRow(["광주남구청사", "(예시 — 지우고 쓰세요) 본관 옥상 방수 공사", "방수", "본관", "옥상", "방수층", "○○건설", "02-000-0000", "2025-06-30", "", "12000000", "", "하자보수보증", ""]);
  sheet.addRow(["광주남구청사", "(예시 — 지우고 쓰세요) 옥상 우레탄 방수재", "방수", "본관", "옥상", "방수층", "○○화학", "02-000-0000", "2025-06-30", "10", "", "", "품질보증서", "누수 발생 시 무상 재시공"]);
  for (const n of [2, 3]) sheet.getRow(n).font = { color: { argb: "FF888888" }, italic: true };
  const note = workbook.addWorksheet("작성 안내");
  note.addRows([
    ["1. '일괄 등록' 시트의 2·3번째 줄(예시)은 지우고, 보증 1건을 1줄로 적습니다."],
    [`2. 사업장명은 13곳 이름 그대로 적습니다: ${OFFICES.map((o) => o.name).join(", ")}`],
    ["3. 공종은 '공종 목록' 시트의 이름을 그대로 적습니다."],
    ["4. 준공일은 2025-06-30 처럼 적습니다. 보증기간(년)을 비우면 공종의 법정 기본 기간을 씁니다. 계약서 기간이 다르면 계약서 기간을 적습니다."],
    ["5. 업체는 회사명과 대표번호만 적습니다. 개인 휴대폰 번호·이름은 적지 않습니다."],
    [`6. 보증 종류는 '하자보수보증' 또는 '품질보증서'로 적습니다 (비우면 하자보수보증). 품질보증서는 공사명 칸에 제품·공사명, 시공업체 칸에 보증 발급사, 준공일 칸에 보증 시작일, 보증기간(년)에 보증서의 기간(1~30년, 꼭 적기)을 적고 보증금 칸은 비웁니다.`],
    [`7. 한 번에 ${IMPORT_MAX_ROWS}줄까지 올릴 수 있습니다. 한 줄이라도 틀리면 아무것도 등록되지 않고, 틀린 줄을 알려 줍니다.`],
  ]);
  note.getColumn(1).width = 120;
  addTradeSheet(workbook);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** 엑셀 칸 값 → 글자 (날짜 칸은 YYYY-MM-DD, 숫자는 그대로 글자로) */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text.trim(); // 하이퍼링크 등
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue); // 수식 결과
    if ("richText" in value) return value.richText.map((r) => r.text).join("").trim();
    return "";
  }
  return String(value).trim();
}

const OFFICE_BY_NAME = new Map(OFFICES.map((o) => [o.name, o.id]));
const TRADE_BY_LABEL = new Map(TRADES.map((t) => [t.label, t.code]));
const KIND_BY_LABEL = new Map<string, WarrantyKind>([
  ["하자보수보증", "defect"],
  ["하자보증", "defect"],
  ["품질보증서", "quality"],
  ["품질보증", "quality"],
]);

export type ImportRow = { officeId: number; value: ValidWarranty };
export type ImportResult = { ok: true; rows: ImportRow[] } | { ok: false; errors: string[] };

/** 일괄 등록 파일을 읽어 검사한다. 한 줄이라도 틀리면 오류 목록만 돌려준다 (전부 아니면 전무) */
export async function parseImportFile(file: ArrayBuffer): Promise<ImportResult> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(file);
  } catch {
    return { ok: false, errors: ["엑셀(.xlsx) 파일을 읽을 수 없습니다. 양식을 받아 다시 작성해 주세요."] };
  }
  const sheet = workbook.getWorksheet("일괄 등록") ?? workbook.worksheets[0];
  if (!sheet) return { ok: false, errors: ["시트를 찾을 수 없습니다."] };

  const headers = IMPORT_HEADERS.map((_, i) => cellText(sheet.getRow(1).getCell(i + 1).value));
  const legacy = headers.slice(LEGACY_HEADER_COUNT).every((h) => h === "");
  const expected = legacy ? IMPORT_HEADERS.slice(0, LEGACY_HEADER_COUNT) : IMPORT_HEADERS;
  if (headers.slice(0, expected.length).join("|") !== expected.join("|")) {
    return { ok: false, errors: ["첫 줄(열 이름)이 양식과 다릅니다. [양식 받기]로 받은 파일에 작성해 주세요."] };
  }

  const rows: ImportRow[] = [];
  const errors: string[] = [];
  let count = 0;
  sheet.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const c = IMPORT_HEADERS.map((_, i) => cellText(row.getCell(i + 1).value));
    if (c.every((v) => v === "")) return;
    count += 1;
    if (count > IMPORT_MAX_ROWS) return;
    const [officeName, title, tradeLabel, building, floor, part, contractor, phone, completedOn, years, bond, bondExpires, kindLabel, coverage] = c;
    if (title.startsWith("(예시")) {
      errors.push(`${n}번째 줄: 예시 줄입니다. 지우고 올려 주세요.`);
      return;
    }
    const officeId = OFFICE_BY_NAME.get(officeName);
    if (!officeId) {
      errors.push(`${n}번째 줄: 사업장명 "${officeName.slice(0, 20)}"을(를) 찾을 수 없습니다.`);
      return;
    }
    const kind = kindLabel === "" ? "defect" : KIND_BY_LABEL.get(kindLabel.replace(/\s/g, ""));
    if (!kind) {
      errors.push(`${n}번째 줄: 보증 종류는 '하자보수보증' 또는 '품질보증서'로 적어 주세요.`);
      return;
    }
    const trade = TRADE_BY_LABEL.get(tradeLabel) ?? (getTrade(tradeLabel) ? tradeLabel : "");
    // 법정 기본 기간은 하자보수보증에만 쓴다. 품질보증서는 보증서의 기간을 꼭 적게 한다
    const defaultYears = kind === "defect" ? getTrade(trade)?.years : undefined;
    const input: WarrantyInput = {
      kind,
      coverage: coverage ?? "",
      title,
      trade,
      building,
      floor,
      part,
      contractor,
      contractorPhone: phone,
      completedOn,
      years: years !== "" ? years : defaultYears ? String(defaultYears) : "",
      bondAmount: bond,
      bondExpiresOn: bondExpires,
    };
    const v = validateWarranty(input);
    if (v.ok) rows.push({ officeId, value: v.value });
    else errors.push(`${n}번째 줄: ${Object.values(v.errors).join(" / ")}`);
  });

  if (count > IMPORT_MAX_ROWS) return { ok: false, errors: [`한 번에 ${IMPORT_MAX_ROWS}줄까지 올릴 수 있습니다 (지금 ${count}줄).`] };
  if (errors.length > 0) return { ok: false, errors: errors.slice(0, 30) };
  if (rows.length === 0) return { ok: false, errors: ["등록할 줄이 없습니다."] };
  return { ok: true, rows };
}
