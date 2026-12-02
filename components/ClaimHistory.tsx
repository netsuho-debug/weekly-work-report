"use client";

// PRD-v2-warranty.md must 2 — 관리소장의 하자 청구 기록 (올해)
// 업체가 청구를 거절하면 "청구 거절됨"으로 바꿔 아낀 예산 집계에서 뺀다. 결재·승인은 하지 않고 기록만 한다.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatWon } from "@/lib/amount";
import { CLAIM_LABEL, type ClaimDecision, type ClaimResponse, type ClaimView } from "@/lib/warranty";
import { PANEL } from "./PageShell";

export default function ClaimHistory({ claims, warrantyTitles }: { claims: ClaimView[]; warrantyTitles: Record<number, string> }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(id: number, decision: ClaimDecision) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch("/api/warranty/claims", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, decision }),
      });
      const data = (await res.json().catch(() => null)) as ClaimResponse | null;
      if (data?.ok) router.refresh();
      else setError(data?.message ?? "바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } catch {
      setError("서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label="하자 청구 기록" className={`${PANEL} px-4 sm:px-6`}>
      <h2 className="border-b border-zinc-100 py-3 text-sm font-bold">
        올해 하자 청구 기록 {claims.length}건 <span className="font-normal text-zinc-500">· 주간 보고에서 고른 결과</span>
      </h2>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {claims.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">아직 기록이 없습니다. 주간 보고에 보수 작업을 적으면 보증 중인 공사와 대조해 알려 줍니다.</p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {claims.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{c.taskTitle}</p>
                <p className="text-xs text-zinc-500 tabular-nums">
                  {c.weekStart} 주 · 대상 보증: {warrantyTitles[c.warrantyId] ?? "(지운 보증 건)"} · {c.amount === null ? "금액 미정" : formatWon(c.amount)}
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-xs">
                <span className="sr-only">결과 바꾸기</span>
                <select
                  value={c.decision}
                  disabled={busy === c.id}
                  onChange={(e) => change(c.id, e.target.value as ClaimDecision)}
                  className={`rounded-md border px-2 py-1 text-xs font-semibold ${
                    c.decision === "claimed" ? "border-brand text-brand" : "border-zinc-300 text-zinc-600"
                  }`}
                >
                  {(["claimed", "rejected", "not_applicable"] as const).map((d) => (
                    <option key={d} value={d}>
                      {CLAIM_LABEL[d]}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
