// 하자보증 상태 배지: 보증 중(회색) / 만료 임박(주황, D-day) / 만료(흐린 회색)
// 색만으로 구분하지 않도록 글자와 남은 일수를 항상 함께 보여 준다. (화면 규칙: 주황 = 예외·알림)

import { daysUntil, STATUS_LABEL, statusOf, type WarrantyKind } from "@/lib/warranty";

/** 품질보증서 표시 (PRD 11장). 하자보수보증은 기본이라 따로 표시하지 않는다 */
export function KindTag({ kind }: { kind: WarrantyKind }) {
  if (kind !== "quality") return null;
  return (
    <span className="mr-1.5 inline-block rounded bg-emerald-50 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/30">
      품질보증
    </span>
  );
}

const STYLE = {
  active: "bg-zinc-100 text-zinc-700 ring-zinc-500/30",
  expiring: "bg-orange-100 text-orange-800 ring-orange-600/30",
  expired: "bg-white text-zinc-400 ring-zinc-300",
} as const;

export default function WarrantyBadge({ expiresOn, today }: { expiresOn: string; today: string }) {
  const status = statusOf(expiresOn, today);
  const left = daysUntil(expiresOn, today);
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${STYLE[status]}`}>
      {STATUS_LABEL[status]}
      {status !== "expired" && <span className="tabular-nums">· {left === 0 ? "D-day" : `D-${left}`}</span>}
    </span>
  );
}
