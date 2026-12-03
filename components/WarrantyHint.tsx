"use client";

// PRD-v2-warranty.md must 2 — 보고 입력 중 하자 청구 알림
// 보수·수리로 보이는 작업이 보증 중인 공사와 겹치면, 작업 카드 바로 아래에 주황 안내를 띄운다.
//  - 제출을 막지 않는다. [청구함] / [해당 없음] 중 하나를 고르면 바로 기록된다 (고르지 않아도 제출할 수 있다).
//  - 단정하지 않는다: "~일 수 있습니다, 확인하세요". 근거가 된 보증 건(공사명·만료일)을 함께 보여 준다.

import { getTrade, KIND_TEXT, locationText, type ClaimDecision, type ClaimView, type WarrantyView } from "@/lib/warranty";
import { matchWarranties } from "@/lib/warranty-match";

export type DecideFn = (warrantyId: number, taskTitle: string, amount: string, decision: "claimed" | "not_applicable") => void;

type Props = {
  title: string;
  content: string;
  amount: string;
  warranties: readonly WarrantyView[];
  /** 이번 주에 이미 남긴 결정들 */
  claims: readonly ClaimView[];
  /** 지금 기록 중인 보증 건 번호 (버튼을 잠깐 막는다) */
  pending: number | null;
  today: string;
  onDecide: DecideFn;
};

export default function WarrantyHint({ title, content, amount, warranties, claims, pending, today, onDecide }: Props) {
  const matches = matchWarranties(`${title} ${content}`, warranties, today);
  if (matches.length === 0) return null;
  const taskTitle = title.trim();
  // 품질보증서(PRD 11장)만 걸렸으면 문구를 "제품·보증 발급사" 쪽으로 바꾼다
  const onlyQuality = matches.every((m) => m.warranty.kind === "quality");

  const decisionOf = (warrantyId: number): ClaimDecision | null =>
    claims.find((c) => c.warrantyId === warrantyId && c.taskTitle === taskTitle)?.decision ?? null;

  return (
    <div role="note" className="-mt-1 space-y-2 rounded-xl border border-orange-300 bg-orange-50 px-3 py-3 text-sm text-orange-950 sm:px-4">
      <p className="font-semibold">
        {onlyQuality ? "⚠ 품질보증 기간 중인 제품·공사일 수 있습니다" : "⚠ 하자보증(품질보증) 기간 중인 공사 구간일 수 있습니다"}
      </p>
      <p className="text-xs text-orange-900">
        {onlyQuality
          ? "자체 예산으로 고치기 전에 보증 발급사(제조·시공사)에 무상 보수를 요청할 수 있는지 확인하세요."
          : "자체 예산으로 고치기 전에 시공업체(품질보증서는 발급사)에 하자보수를 청구할 수 있는지 확인하세요."}
      </p>
      <ul className="space-y-2">
        {matches.map(({ warranty: w, reason }) => {
          const decided = decisionOf(w.id);
          const canDecide = taskTitle !== "";
          return (
            <li key={w.id} className="rounded-lg bg-white px-3 py-2">
              <p className="text-sm font-medium text-zinc-900">
                {w.kind === "quality" && <span className="mr-1 text-xs font-semibold text-emerald-700">[품질보증]</span>}
                {w.title}
              </p>
              <p className="text-xs text-zinc-600">
                {getTrade(w.trade)?.label ?? w.trade}
                {locationText(w) && ` · ${locationText(w)}`} · {KIND_TEXT[w.kind].startShort} {w.completedOn} · <strong>보증 {w.expiresOn}까지</strong>
                {w.contractor && ` · ${w.contractor}`}
                {w.contractorPhone && ` ${w.contractorPhone}`}
              </p>
              <p className="text-[11px] text-zinc-500">판단 근거: {reason}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {(["claimed", "not_applicable"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    disabled={!canDecide || pending === w.id}
                    aria-pressed={decided === d}
                    onClick={() => onDecide(w.id, taskTitle, amount, d)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${
                      decided === d ? "border-brand bg-brand text-white" : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
                    }`}
                  >
                    {d === "claimed" ? (w.kind === "quality" ? "발급사에 요청함" : "업체에 청구함") : "해당 없음"}
                  </button>
                ))}
                {!canDecide && <span className="text-xs text-zinc-500">작업명을 먼저 적어 주세요</span>}
                {decided === "rejected" && <span className="text-xs text-zinc-500">업체가 청구를 거절한 건으로 기록돼 있습니다</span>}
                {decided !== null && decided !== "rejected" && <span className="text-xs text-zinc-500">기록됨 ✓</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
