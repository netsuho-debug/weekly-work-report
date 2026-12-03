// PRD-v2-warranty.md must 1·2 — 관리소장의 하자보증 화면 `/warranty` (내 청사만)
// - 보증 대장(등록·고치기·지우기)과 올해 하자 청구 기록, "아낀 예산" 한 줄
// - 주간 보고 제출 뒤 [대장에 등록]으로 들어오면 ?title=&content= 로 공사명을 채운 입력 폼을 바로 연다 (개발 단위 7)
// 보고 입력 화면과 같은 틀: 사업장 코드로 들어온 사람만, 청사는 접속 정보에서만 정한다.
// 오늘 날짜(만료 임박 계산)를 읽기 전에 connection() 으로 "요청 때 계산"하게 한다 (Cache Components).

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import ClaimHistory from "@/components/ClaimHistory";
import { BAND_BUTTON, PageBand, PageShell } from "@/components/PageShell";
import WarrantyManager from "@/components/WarrantyManager";
import { formatWon } from "@/lib/amount";
import { getSignedInOffice } from "@/lib/offices";
import { TITLE_MAX as TASK_TITLE_MAX, CONTENT_MAX } from "@/lib/schema";
import { getSessionOfficeId } from "@/lib/session";
import { savedBudget, statusOf, todayKst, type ClaimView, type WarrantyView } from "@/lib/warranty";
import { fetchClaims, fetchWarranties } from "@/lib/warranty-db";

export const metadata: Metadata = {
  title: "하자·품질보증 대장 | 청사별 주간 공사·작업 현황",
};

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function WarrantyScreen({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const office = getSignedInOffice((await getSessionOfficeId()) ?? 0); // 테스트청사 포함
  if (!office) redirect("/");

  // 주간 보고에서 넘어온 작업 (주소 값은 믿지 않고 길이만 잘라 입력 칸의 처음 값으로만 쓴다)
  const params = await searchParams;
  const prefillTitle = (first(params.title) ?? "").trim().slice(0, TASK_TITLE_MAX);
  const prefill = prefillTitle ? { title: prefillTitle, content: (first(params.content) ?? "").slice(0, CONTENT_MAX) } : null;

  const today = todayKst();
  let items: WarrantyView[] | null = null;
  let claims: ClaimView[] = [];
  try {
    [items, claims] = await Promise.all([fetchWarranties(office.id), fetchClaims(office.id, `${today.slice(0, 4)}-01-01`)]);
  } catch {
    items = null; // 원인은 서버 로그에 남았다
  }
  const expiring = (items ?? []).filter((w) => statusOf(w.expiresOn, today) === "expiring").length;
  const saved = savedBudget(claims);
  const titles = Object.fromEntries((items ?? []).map((w) => [w.id, w.title]));

  return (
    <PageShell>
      <PageBand
        title={`${office.name} 하자·품질보증`}
        right={
          <Link href="/report" className={BAND_BUTTON}>
            주간 보고로
          </Link>
        }
      >
        <p className="mt-1.5 text-sm text-sky-200">준공한 공사의 하자보증과 제조·시공사의 품질보증서를 등록해 두면, 만료가 가까운 순으로 보여 줍니다.</p>
        {items !== null && (
          <p className="mt-2 text-sm">
            <span className="text-sky-200">올해 하자 청구로 아낀 예산 </span>
            <strong className="text-lg tabular-nums">{formatWon(saved.amount)}</strong>
            <span className="text-xs text-sky-200"> ({saved.count}건)</span>
          </p>
        )}
        <p role="note" className="mt-3 border-t border-white/15 pt-2.5 text-xs text-sky-100">
          ⚠ 보증기간은 계약서·보증서에 적힌 기간이 우선입니다. 업체는 회사명과 대표번호만 적어 주세요.
        </p>
      </PageBand>

      {expiring > 0 && (
        <p role="status" className="rounded-lg bg-orange-100 px-4 py-2.5 text-sm font-medium text-orange-900">
          ⏰ 90일 안에 만료되는 보증 {expiring}건 — 만료 전에 마지막 하자 점검을 해 주세요.
        </p>
      )}

      {items === null ? (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          하자보증 대장을 불러오지 못했습니다. 잠시 후 화면을 새로고침해 주세요.
        </p>
      ) : (
        <>
          <WarrantyManager items={items} today={today} prefill={prefill} />
          <ClaimHistory claims={claims} warrantyTitles={titles} />
        </>
      )}
    </PageShell>
  );
}

export default function WarrantyPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="p-8 text-center text-zinc-500">불러오는 중...</p>}>
      <WarrantyScreen searchParams={searchParams} />
    </Suspense>
  );
}
