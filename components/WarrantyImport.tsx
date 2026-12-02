"use client";

// PRD-v2-warranty.md 개발 단위 6 — 부서용 엑셀 일괄 등록 (양식 받기 → 작성 → 올리기)

import { useRouter } from "next/navigation";
import { useState } from "react";

type ImportResponse = { ok: true; count: number } | { ok: false; message: string; errors?: string[] };

export default function WarrantyImport() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResponse | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setResult({ ok: false, message: "올릴 엑셀 파일을 골라 주세요." });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/warranty/import", { method: "POST", body: data });
      const body = (await res.json().catch(() => null)) as ImportResponse | null;
      setResult(body ?? { ok: false, message: "서버가 응답하지 못했습니다. 잠시 후 다시 시도해 주세요." });
      if (body?.ok) {
        form.reset();
        router.refresh();
      }
    } catch {
      setResult({ ok: false, message: "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-sm sm:px-6">
      <summary className="cursor-pointer font-semibold">엑셀로 한꺼번에 등록하기 (기존 공사)</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-zinc-600">
          1차 버전 전에 끝난 공사 중 보증이 남은 것을 한꺼번에 넣을 때 씁니다. 양식을 받아 작성한 뒤 올리세요. 한 줄이라도 틀리면
          아무것도 등록되지 않고 틀린 줄을 알려 줍니다.
        </p>
        <a
          href="/api/warranty/export?template=1"
          download
          className="inline-block rounded-md border border-brand px-3 py-1.5 text-xs font-semibold text-brand hover:bg-blue-50"
        >
          양식 받기
        </a>
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <label htmlFor="warranty-file" className="sr-only">
            엑셀 파일
          </label>
          <input id="warranty-file" name="file" type="file" accept=".xlsx" className="min-w-0 flex-1 text-xs" />
          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {busy ? "올리는 중..." : "올리기"}
          </button>
        </form>
        {result && (
          <div role={result.ok ? "status" : "alert"} className={`rounded-md px-3 py-2 text-xs ${result.ok ? "bg-zinc-50 text-zinc-800" : "bg-red-50 text-red-800"}`}>
            {result.ok ? `${result.count}건을 등록했습니다.` : result.message}
            {!result.ok && result.errors && (
              <ul className="mt-1 list-disc pl-4">
                {result.errors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
