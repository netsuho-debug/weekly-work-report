// PRD-v2-warranty.md must 2 — 주간 보고 작업이 "보수·수리"인지, 또 보증 중인 공사와 겹치는지 판별하는 규칙
// 화면(보고 입력)에서 글자를 칠 때마다 바로 돌려야 하므로, 외부 AI 대신 정해진 낱말 규칙으로 판별한다.
// (AI 를 쓰면 입력마다 외부 전송·비용·지연이 생긴다. 공종 추정만 AI 를 쓴다 — /api/warranty/guess)
//
// AI가 지킬 규칙(PRD 5장)과 같은 원칙: 단정하지 않는다. 화면 문구는 항상 "~일 수 있습니다, 확인하세요".

import { getTrade, statusOf, type WarrantyView } from "./warranty";

/** 보수·수리로 보이게 하는 낱말 */
const REPAIR_WORDS = ["보수", "수리", "교체", "하자", "누수", "균열", "크랙", "파손", "고장", "불량", "결로", "들뜸", "박리", "탈락", "재시공", "부식", "막힘", "누전", "작동불량", "깨짐", "갈라짐", "침하"];

/** 공사 완료(대장 등록 후보)로 보이게 하는 낱말 */
const COMPLETION_WORDS = ["완료", "준공", "설치", "시공", "교체공사", "신설", "개선공사", "공사"];

/** 공종마다 작업 글에 나오기 쉬운 낱말 (위치 낱말과 함께 보증 건을 찾는 데 쓴다) */
export const TRADE_WORDS: Record<string, readonly string[]> = {
  waterproof: ["방수", "누수", "옥상", "우레탄", "시트방수"],
  roof: ["지붕", "누수", "기와", "징크"],
  paint: ["도장", "페인트", "도색"],
  window: ["창호", "창문", "창틀", "샷시", "새시", "유리", "결로", "자동문", "출입문"],
  plaster_tile: ["타일", "미장", "줄눈"],
  interior: ["실내", "천장", "천정", "바닥재", "칸막이", "도배", "인테리어"],
  masonry: ["조적", "벽돌", "석재", "석공"],
  metal: ["난간", "철물", "핸드레일"],
  sheet_metal: ["판금", "홈통", "후레싱"],
  rc: ["콘크리트", "균열", "크랙"],
  structure_major: ["기둥", "내력벽", "구조"],
  // "보"(구조 부재)는 "보수"에도 들어 있어 쓰지 않는다
  structure: ["구조", "슬래브", "균열"],
  building_etc: [],
  assembly: ["조립"],
  mech: ["배관", "급수", "배수", "급배수", "냉난방", "공조", "공기조화", "환기", "냉각탑", "가스", "배연", "자동제어", "냉온수기", "펌프", "덕트"],
  elevator: ["승강기", "엘리베이터", "에스컬레이터", "리프트"],
  boiler: ["보일러"],
  building_equip: ["설비"],
  earth: ["토공", "성토", "절토"],
  asphalt: ["아스팔트", "포장", "주차장"],
  landscape: ["조경", "수목", "식재", "잔디", "화단"],
  water_pipe: ["상수도", "하수도", "관로", "맨홀"],
  fire_suppress: ["소화", "스프링클러", "소화전", "감지기", "화재탐지", "수신기", "소방"],
  fire_alarm: ["유도등", "비상조명", "비상방송", "비상경보", "피난"],
  elec_building: ["전기", "조명", "배선", "분전반", "콘센트", "등기구", "LED", "누전"],
  elec_substation: ["변전", "수변전", "변압기", "수전"],
  // "모듈"은 LED 모듈 등에도 쓰여 넣지 않는다
  elec_power_gen: ["태양광", "발전", "인버터", "접속반"],
  elec_power_gen_structure: ["태양광", "발전", "구조물", "가대"],
  elec_etc: ["전기"],
  telecom_building: ["통신", "CCTV", "방송", "네트워크", "전화"],
  telecom_major: ["통신", "케이블", "교환기"],
  other: [],
};

const has = (text: string, words: readonly string[]) => words.some((w) => w !== "" && text.includes(w));

export function isRepairTask(text: string): boolean {
  return has(text, REPAIR_WORDS);
}

/** 대장 등록을 제안할 만한 "공사 완료" 작업인지 (보수·수리 작업은 제외) */
export function isCompletionTask(text: string): boolean {
  return has(text, COMPLETION_WORDS) && !isRepairTask(text);
}

/** 위치 낱말: 2글자 이상만 쓴다 ("1층" 같은 흔한 층 표기는 공종과 함께일 때만 의미가 있어 따로 다룬다) */
function locationHits(text: string, w: Pick<WarrantyView, "building" | "floor" | "part">): { part: boolean; any: boolean } {
  const ok = (s: string) => s.length >= 2 && text.includes(s);
  const part = ok(w.part);
  return { part, any: part || ok(w.building) || ok(w.floor) };
}

export type WarrantyMatch = { warranty: WarrantyView; reason: string };

/**
 * 작업 1건과 겹칠 수 있는 보증 중(만료 전) 공사를 찾는다. 보수·수리 작업이 아니면 빈 배열.
 * 겹친다고 보는 경우: ① 공종 낱말 + 위치 낱말이 함께 나옴 ② 공종 낱말이 나오고 그 보증 건에 위치가 없음
 *                     ③ 부위 낱말(예: "방수층")이 그대로 나옴
 * 가장 그럴듯한 것부터 최대 3건.
 */
export function matchWarranties(text: string, warranties: readonly WarrantyView[], today: string): WarrantyMatch[] {
  const t = text.trim();
  if (t === "" || !isRepairTask(t)) return [];
  const found: (WarrantyMatch & { score: number })[] = [];
  for (const w of warranties) {
    if (statusOf(w.expiresOn, today) === "expired") continue;
    const tradeHit = has(t, TRADE_WORDS[w.trade] ?? []);
    const loc = locationHits(t, w);
    const noLocation = w.building === "" && w.floor === "" && w.part === "";
    const label = getTrade(w.trade)?.label ?? "같은 공종";
    if (tradeHit && loc.any) found.push({ warranty: w, reason: `${label} · 위치가 겹침`, score: 3 });
    else if (loc.part) found.push({ warranty: w, reason: "부위가 겹침", score: 2 });
    else if (tradeHit && noLocation) found.push({ warranty: w, reason: `${label} 공종이 겹침`, score: 1 });
  }
  return found
    .sort((a, b) => b.score - a.score || a.warranty.expiresOn.localeCompare(b.warranty.expiresOn))
    .slice(0, 3)
    .map(({ warranty, reason }) => ({ warranty, reason }));
}

/** 낱말로 공종을 짐작한다 (AI 를 쓸 수 없을 때의 대안). 못 찾으면 null */
export function guessTradeByWords(text: string): string | null {
  let best: { code: string; hits: number } | null = null;
  for (const [code, words] of Object.entries(TRADE_WORDS)) {
    const hits = words.filter((w) => text.includes(w)).length;
    if (hits > 0 && (best === null || hits > best.hits)) best = { code, hits };
  }
  return best?.code ?? null;
}
