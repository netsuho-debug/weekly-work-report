// PRD-v2-warranty.md must 1 — 부서용 하자보증 현황 `/dashboard/warranty` (13곳 전체, 보기 전용)
// - 만료가 가까운 순으로 보여 주고, 청사·공종 묶음·보증 종류로 골라 볼 수 있다 (?office=N&group=이름&kind=quality, 주소에 남는다)
// - 품질보증서(PRD 11장)도 같은 목록에 [품질보증] 표시로 함께 보여 준다
// - 머리띠 숫자 3개: 보증 중 / 만료 임박(90일 이내) / 만료. 숫자 한 줄만 쓰고 그래프는 쓰지 않는다 (PRD 6장)
// - 고치기는 관리소장 화면에서만 한다 (PRD 9장 4번: 부서는 조회)

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import AutoSubmitSelect from "@/components/AutoSubmitSelect";
import { BAND_BUTTON, PageBand, PageShell, PANEL } from "@/components/PageShell";
import WarrantyBadge, { KindTag } from "@/components/WarrantyBadge";
import WarrantyImport from "@/components/WarrantyImport";
import { noscriptButtonClass, selectClass } from "@/components/WeekPicker";
import { formatWon } from "@/lib/amount";
import { getOfficeById, OFFICES } from "@/lib/offices";
import { isDeptSession } from "@/lib/session";
import {
  getTrade,
  isWarrantyKind,
  KIND_LABEL,
  KIND_TEXT,
  locationText,
  savedBudget,
  sortByExpiry,
  statusOf,
  todayKst,
  TRADE_GROUPS,
  type ClaimView,
  type WarrantyView,
} from "@/lib/warranty";
import { fetchClaims, fetchWarranties } from "@/lib/warranty-db";

export const metadata: Metadata = {
  title: "하자·품질보증 현황 | 청사별 주간 공사·작업 현황",
};

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function WarrantyDashboard({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  if (!(await isDeptSession())) redirect("/");

  const params = await searchParams;
  const officeParam = first(params.office);
  const officeId = officeParam && /^\d{1,2}$/.test(officeParam) ? (getOfficeById(Number(officeParam))?.id ?? null) : null;
  const groupParam = first(params.group);
  const group = groupParam && TRADE_GROUPS.includes(groupParam) ? groupParam : null;
  const kindParam = first(params.kind) ?? "";
  const kind = isWarrantyKind(kindParam) ? kindParam : null;

  const today = todayKst();
  let all: WarrantyView[] | null = null;
  let claims: ClaimView[] = [];
  try {
    [all, claims] = await Promise.all([fetchWarranties(null), fetchClaims(null, `${today.slice(0, 4)}-01-01`)]);
  } catch {
    all = null; // 원인은 서버 로그에 남았다
  }
  // 아낀 예산 (must 2): 고른 사업장 기준. 공종 고르기와는 관계없이 청구 기록 전체로 센다
  const saved = savedBudget(claims.filter((c) => officeId === null || c.officeId === officeId));

  const filtered = (all ?? []).filter(
    (w) =>
      (officeId === null || w.officeId === officeId) &&
      (group === null || getTrade(w.trade)?.group === group) &&
      (kind === null || w.kind === kind),
  );
  const sorted = sortByExpiry(filtered, today);
  const count = (s: "active" | "expiring" | "expired") => filtered.filter((w) => statusOf(w.expiresOn, today) === s).length;

  return (
    <PageShell width="lg">
      <PageBand
        title="하자·품질보증 현황"
        right={
          <Link href="/dashboard" className={BAND_BUTTON}>
            주간 현황으로
          </Link>
        }
      >
        <div className="mt-1 flex items-center justify-between gap-3">
          <p className="text-xs text-sky-200">13곳 관리소장이 등록한 하자보수보증·품질보증서 · 만료가 가까운 순 · 오늘 {today}</p>
          {/* 파일 내려받기라서 화면 이동용 Link 가 아닌 일반 링크 */}
          <a
            href="/api/warranty/export"
            download
            className="shrink-0 whitespace-nowrap rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-brand-dark hover:bg-sky-50"
          >
            엑셀
          </a>
        </div>
        {all !== null && (
          <div role="status" className="mt-4 grid grid-cols-3 gap-3 border-t border-white/15 pt-3.5">
            {(
              [
                ["active", "보증 중"],
                ["expiring", "만료 임박(90일)"],
                ["expired", "만료"],
              ] as const
            ).map(([s, label]) => (
              <div key={s}>
                <p className="text-xs text-sky-200 sm:text-sm">{label}</p>
                <p className="mt-0.5 tabular-nums">
                  <span className="text-xl font-bold sm:text-3xl">{count(s)}</span>
                  <span className="ml-0.5 text-xs text-sky-200 sm:text-sm">건</span>
                </p>
              </div>
            ))}
          </div>
        )}
        {all !== null && (
          <p className="mt-3 border-t border-white/15 pt-3 text-sm">
            <span className="text-sky-200">올해 하자 청구로 아낀 예산{officeId !== null && ` (${getOfficeById(officeId)?.name})`} </span>
            <strong className="text-lg tabular-nums">{formatWon(saved.amount)}</strong>
            <span className="text-xs text-sky-200"> ({saved.count}건)</span>
          </p>
        )}
      </PageBand>

      {all === null ? (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          하자보증 현황을 불러오지 못했습니다. 잠시 후 화면을 새로고침해 주세요.
        </p>
      ) : (
        <>
          {count("expiring") > 0 && (
            <p role="status" className="rounded-lg bg-orange-100 px-4 py-2.5 text-sm font-medium text-orange-900">
              ⏰ 90일 안에 만료되는 보증 {count("expiring")}건 · 해당 청사에 마지막 하자 점검을 요청하세요.
            </p>
          )}

          <section aria-label="하자보증 목록" className={`${PANEL} px-4 sm:px-6`}>
            <form action="/dashboard/warranty" method="get" className="flex flex-wrap gap-2 border-b border-zinc-100 py-3">
              <label htmlFor="w-office" className="sr-only">
                사업장 고르기
              </label>
              <AutoSubmitSelect key={`o${officeId ?? "all"}`} id="w-office" name="office" defaultValue={officeId === null ? "" : String(officeId)} className={selectClass}>
                <option value="">전체 사업장</option>
                {OFFICES.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </AutoSubmitSelect>
              <label htmlFor="w-group" className="sr-only">
                공종 고르기
              </label>
              <AutoSubmitSelect key={`g${group ?? "all"}`} id="w-group" name="group" defaultValue={group ?? ""} className={selectClass}>
                <option value="">전체 공종</option>
                {TRADE_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </AutoSubmitSelect>
              <label htmlFor="w-kind" className="sr-only">
                보증 종류 고르기
              </label>
              <AutoSubmitSelect key={`k${kind ?? "all"}`} id="w-kind" name="kind" defaultValue={kind ?? ""} className={selectClass}>
                <option value="">전체 종류</option>
                {(["defect", "quality"] as const).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </AutoSubmitSelect>
              <noscript>
                <button type="submit" className={noscriptButtonClass}>
                  보기
                </button>
              </noscript>
            </form>

            {sorted.length === 0 ? (
              <p className="py-6 text-center text-sm text-zinc-500">
                {(all ?? []).length === 0 ? "아직 등록된 보증 건이 없습니다. 관리소장이 하자보증 화면에서 등록합니다." : "고른 조건에 맞는 보증 건이 없습니다."}
              </p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {sorted.map((w) => (
                  <li key={w.id} className="py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm">
                          <span className="font-semibold text-brand">{getOfficeById(w.officeId)?.name}</span>
                          <span className="mx-1.5 text-zinc-300">|</span>
                          <KindTag kind={w.kind} />
                          <span className="font-semibold">{w.title}</span>
                        </p>
                        <p className="text-xs text-zinc-500">
                          {getTrade(w.trade)?.label ?? w.trade}
                          {locationText(w) && ` · ${locationText(w)}`}
                        </p>
                      </div>
                      <WarrantyBadge expiresOn={w.expiresOn} today={today} />
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-600 tabular-nums">
                      {KIND_TEXT[w.kind].startShort} {w.completedOn} → 만료 <strong>{w.expiresOn}</strong> ({w.years}년)
                      {w.contractor && ` · ${w.contractor}`}
                      {w.contractorPhone && ` ${w.contractorPhone}`}
                      {w.bondAmount !== null && ` · 보증금 ${formatWon(w.bondAmount)}`}
                    </p>
                    {w.coverage && <p className="mt-0.5 text-xs text-zinc-500">보증 범위: {w.coverage}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <WarrantyImport />
        </>
      )}
    </PageShell>
  );
}

export default function WarrantyDashboardPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="p-8 text-center text-zinc-500">불러오는 중...</p>}>
      <WarrantyDashboard searchParams={searchParams} />
    </Suspense>
  );
}
