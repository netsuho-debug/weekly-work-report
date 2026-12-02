"use client";

// PRD-v2-warranty.md must 1 — 관리소장의 하자보증 대장 화면 (내 청사만)
// 위: [+ 보증 건 등록] 버튼과 입력 폼 / 아래: 만료가 가까운 순 목록 (고치기·지우기)
// 저장·고치기·지우기 뒤에는 router.refresh() 로 서버가 다시 읽은 목록을 보여 준다.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatAmountInput, formatWon } from "@/lib/amount";
import {
  addYears,
  EMPTY_INPUT,
  getTrade,
  isValidDate,
  locationText,
  sortByExpiry,
  toInput,
  TRADE_GROUPS,
  TRADES,
  validateWarranty,
  type WarrantyErrors,
  type WarrantyField,
  type WarrantyInput,
  type WarrantyResponse,
  type WarrantyView,
} from "@/lib/warranty";
import { PANEL } from "./PageShell";
import WarrantyBadge from "./WarrantyBadge";

const inputBase =
  "w-full rounded-md border bg-white px-3 py-2 text-base text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2";
const inputOk = " border-zinc-300 focus:border-brand focus:ring-brand/30";
const inputError = " border-red-500 focus:border-red-600 focus:ring-red-600/30";

type Editing = { kind: "new" } | { kind: "edit"; id: number } | null;

type Prefill = { title: string; content: string } | null;

export default function WarrantyManager({ items, today, prefill = null }: { items: WarrantyView[]; today: string; prefill?: Prefill }) {
  const router = useRouter();
  // 주간 보고에서 [대장에 등록]으로 들어오면 공사명을 채운 등록 폼을 바로 연다
  const [editing, setEditing] = useState<Editing>(prefill ? { kind: "new" } : null);
  const [input, setInput] = useState<WarrantyInput>(prefill ? { ...EMPTY_INPUT, title: prefill.title } : EMPTY_INPUT);
  /** AI 가 채운 공종이면 그 공종 코드 (관리소장이 공종을 바꾸면 지운다) */
  const [aiTrade, setAiTrade] = useState<{ code: string; source: "ai" | "words" } | null>(null);
  const [guessing, setGuessing] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<WarrantyField, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<WarrantyErrors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const check = validateWarranty(input);
  const errors: WarrantyErrors = { ...(check.ok ? {} : check.errors), ...serverErrors };
  const show = (f: WarrantyField) => (submitted || touched[f] ? errors[f] : undefined);

  const trade = getTrade(input.trade);
  const yearsNum = /^\d{1,2}$/.test(input.years) ? Number(input.years) : null;
  const previewExpires =
    isValidDate(input.completedOn) && yearsNum !== null && yearsNum >= 1 && yearsNum <= 10 ? addYears(input.completedOn, yearsNum) : null;

  /** AI 공종 추정: 결과를 공종 칸에 채우고(기본 보증기간도 함께), "AI 추정 — 계약서 확인 필요"로 표시한다 */
  async function guessTrade(title: string, content: string) {
    if (title.trim() === "") return;
    setGuessing(true);
    try {
      const res = await fetch("/api/warranty/guess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim().slice(0, 50), content: content.slice(0, 500) }),
      });
      const data = (await res.json().catch(() => null)) as { ok: boolean; trade?: string | null; source?: "ai" | "words" | null } | null;
      if (data?.ok && data.trade && data.source) {
        const code = data.trade;
        const source = data.source;
        set("trade", code);
        setAiTrade({ code, source });
      } else if (data?.ok) {
        setMessage({ kind: "error", text: "공종을 짐작하지 못했습니다. 직접 골라 주세요." });
      }
    } catch {
      setMessage({ kind: "error", text: "공종 추정에 실패했습니다. 직접 골라 주세요." });
    } finally {
      setGuessing(false);
    }
  }

  // 주간 보고에서 넘어왔으면 한 번만 공종을 추정한다
  const prefillGuessed = useRef(false);
  useEffect(() => {
    if (!prefill || prefillGuessed.current) return;
    prefillGuessed.current = true;
    void guessTrade(prefill.title, prefill.content);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 처음 열 때 한 번만
  }, []);

  function open(next: Editing, value: WarrantyInput) {
    setEditing(next);
    setInput(value);
    setAiTrade(null);
    setTouched({});
    setSubmitted(false);
    setServerErrors({});
    setMessage(null);
  }

  function set(field: WarrantyField, value: string) {
    // 고친 칸의 서버 오류만 지운다 (undefined 로 덮어쓰면 화면 검사 오류까지 가려지므로 키를 아예 뺀다)
    setServerErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setInput((prev) => {
      const next = { ...prev, [field]: value };
      // 공종을 바꾸면, 보증기간이 비었거나 이전 공종의 기본값 그대로일 때만 새 기본값으로 채운다 (계약서 값으로 고친 것은 지키기)
      if (field === "trade") {
        const before = getTrade(prev.trade)?.years;
        const after = getTrade(value)?.years;
        if (prev.years === "" || (before !== undefined && before !== null && prev.years === String(before))) {
          next.years = after === null || after === undefined ? "" : String(after);
        }
      }
      return next;
    });
  }

  async function send(method: "POST" | "PUT" | "DELETE", body: unknown): Promise<WarrantyResponse | null> {
    try {
      const res = await fetch("/api/warranty", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      try {
        return (await res.json()) as WarrantyResponse;
      } catch {
        return null;
      }
    } catch {
      return null;
    }
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || editing === null) return;
    setSubmitted(true);
    if (!check.ok) return;
    setBusy(true);
    const data = await send(editing.kind === "new" ? "POST" : "PUT", editing.kind === "new" ? { input } : { id: editing.id, input });
    setBusy(false);
    if (data?.ok) {
      setEditing(null);
      setMessage({ kind: "ok", text: editing.kind === "new" ? "보증 건을 등록했습니다." : "보증 건을 고쳤습니다." });
      // 주간 보고에서 넘어온 주소(?title=)를 지운다. 남겨 두면 새로고침할 때 같은 등록 폼이 다시 열린다
      if (prefill) router.replace("/warranty");
      else router.refresh();
    } else {
      if (data && !data.ok && data.errors) setServerErrors(data.errors);
      setMessage({ kind: "error", text: data?.message ?? "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요." });
    }
  }

  async function handleDelete(w: WarrantyView) {
    if (busy) return;
    if (!window.confirm(`"${w.title}" 보증 건을 지울까요? 지우면 되돌릴 수 없습니다.`)) return;
    setBusy(true);
    const data = await send("DELETE", { id: w.id });
    setBusy(false);
    if (data?.ok) {
      if (editing?.kind === "edit" && editing.id === w.id) setEditing(null);
      setMessage({ kind: "ok", text: "보증 건을 지웠습니다." });
      router.refresh();
    } else {
      setMessage({ kind: "error", text: data?.message ?? "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요." });
    }
  }

  const field = (f: WarrantyField, label: string, opts: { required?: boolean; type?: string; placeholder?: string; hint?: string; inputMode?: "numeric" } = {}) => (
    <div>
      <label htmlFor={`w-${f}`} className="mb-1 block text-sm font-medium">
        {label} {opts.required && <span className="text-red-600">*</span>}
      </label>
      <input
        id={`w-${f}`}
        type={opts.type ?? "text"}
        inputMode={opts.inputMode}
        value={input[f]}
        placeholder={opts.placeholder}
        onChange={(e) => set(f, e.target.value)}
        onBlur={() => {
          setTouched((t) => ({ ...t, [f]: true }));
          if (f === "bondAmount") setInput((p) => ({ ...p, bondAmount: formatAmountInput(p.bondAmount) }));
        }}
        aria-invalid={show(f) ? true : undefined}
        aria-describedby={`w-${f}-msg`}
        className={inputBase + (show(f) ? inputError : inputOk)}
      />
      <p id={`w-${f}-msg`} className={`mt-1 text-xs ${show(f) ? "text-red-600" : "text-zinc-500"}`}>
        {show(f) ?? opts.hint ?? ""}
      </p>
    </div>
  );

  const sorted = sortByExpiry(items, today);

  return (
    <div className="space-y-3 sm:space-y-4">
      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={`rounded-lg px-4 py-2.5 text-sm ${message.kind === "error" ? "bg-red-50 text-red-800" : "bg-white text-zinc-700"}`}
        >
          {message.text}
        </p>
      )}

      {editing === null ? (
        <button
          type="button"
          onClick={() => open({ kind: "new" }, EMPTY_INPUT)}
          className="w-full rounded-lg bg-brand px-4 py-3 text-base font-semibold text-white hover:bg-brand-dark"
        >
          + 보증 건 등록
        </button>
      ) : (
        <form onSubmit={handleSave} noValidate aria-label="하자보증 입력" className={`${PANEL} space-y-3 px-4 py-4 sm:px-6 sm:py-5`}>
          <h2 className="text-base font-bold sm:text-lg">{editing.kind === "new" ? "보증 건 등록" : "보증 건 고치기"}</h2>

          {field("title", "공사명", { required: true, placeholder: "예: 본관 옥상 방수 공사" })}

          <div>
            <label htmlFor="w-trade" className="mb-1 block text-sm font-medium">
              공종 <span className="text-red-600">*</span>
            </label>
            <select
              id="w-trade"
              value={input.trade}
              onChange={(e) => {
                set("trade", e.target.value);
                setAiTrade(null); // 직접 고르면 AI 추정 표시를 지운다
              }}
              onBlur={() => setTouched((t) => ({ ...t, trade: true }))}
              className={inputBase + (show("trade") ? inputError : inputOk)}
            >
              <option value="">공종을 고르세요</option>
              {TRADE_GROUPS.map((g) => (
                <optgroup key={g} label={g}>
                  {TRADES.filter((t) => t.group === g).map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.label}
                      {t.years !== null ? ` (${t.years}년)` : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <p className={`mt-1 text-xs ${show("trade") ? "text-red-600" : "text-zinc-500"}`}>
              {show("trade") ??
                (trade ? `근거: ${trade.law}${trade.years !== null ? ` · 기본 ${trade.years}년` : ""}` : "공종을 고르면 법정 기본 보증기간이 채워집니다.")}
            </p>
            {aiTrade && aiTrade.code === input.trade && (
              <p role="status" className="mt-1 rounded-md bg-orange-50 px-2 py-1 text-xs font-medium text-orange-900">
                {aiTrade.source === "ai" ? "AI 추정" : "낱말로 짐작"} — 계약서 확인 필요. 맞으면 그대로 두고, 다르면 직접 고르세요.
              </p>
            )}
            <button
              type="button"
              onClick={() => guessTrade(input.title, prefill?.content ?? "")}
              disabled={guessing || input.title.trim() === ""}
              className="mt-1.5 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
            >
              {guessing ? "공종 추정 중..." : "공사명으로 공종 추정 (AI)"}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {field("completedOn", "준공일", { required: true, type: "date" })}
            {field("years", "보증기간(년)", {
              required: true,
              inputMode: "numeric",
              hint: "계약서 기간이 다르면 계약서대로 고치세요",
            })}
          </div>
          <p role="status" className="rounded-md bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
            만료일: <strong className="tabular-nums">{previewExpires ?? "—"}</strong>
            <span className="text-xs text-zinc-500"> (준공일 + 보증기간, 자동 계산)</span>
          </p>

          <fieldset>
            <legend className="mb-1 text-sm font-medium">위치</legend>
            <div className="grid grid-cols-3 gap-2">
              {field("building", "동", { placeholder: "본관" })}
              {field("floor", "층", { placeholder: "옥상" })}
              {field("part", "부위", { placeholder: "방수층" })}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            {field("contractor", "시공업체", { placeholder: "회사명" })}
            {field("contractorPhone", "업체 대표번호", { placeholder: "02-000-0000", hint: "개인 휴대폰 번호는 적지 마세요" })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field("bondAmount", "하자보수보증금(원)", { inputMode: "numeric", placeholder: "비워도 됨" })}
            {field("bondExpiresOn", "보증증권 만료일", { type: "date" })}
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-lg bg-brand px-4 py-3 text-base font-semibold text-white hover:bg-brand-dark disabled:cursor-wait disabled:opacity-60"
            >
              {busy ? "저장하는 중..." : "저장"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-lg border border-zinc-300 px-4 py-3 text-base font-medium text-zinc-700 hover:bg-zinc-50"
            >
              취소
            </button>
          </div>
          {submitted && !check.ok && (
            <p role="alert" className="text-sm font-medium text-red-600">
              입력을 확인해 주세요. 고쳐야 할 칸이 {Object.keys(check.errors).length}곳 있습니다.
            </p>
          )}
        </form>
      )}

      <section aria-label="하자보증 목록" className={`${PANEL} px-4 sm:px-6`}>
        <h2 className="border-b border-zinc-100 py-3 text-sm font-bold">
          우리 청사 보증 {items.length}건 <span className="font-normal text-zinc-500">· 만료가 가까운 순</span>
        </h2>
        {sorted.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">아직 등록한 보증 건이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {sorted.map((w) => (
              <li key={w.id} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{w.title}</p>
                    <p className="text-xs text-zinc-500">
                      {getTrade(w.trade)?.label ?? w.trade}
                      {locationText(w) && ` · ${locationText(w)}`}
                    </p>
                  </div>
                  <WarrantyBadge expiresOn={w.expiresOn} today={today} />
                </div>
                <p className="mt-1.5 text-xs text-zinc-600 tabular-nums">
                  준공 {w.completedOn} → 만료 <strong>{w.expiresOn}</strong> ({w.years}년)
                  {w.contractor && ` · ${w.contractor}`}
                  {w.contractorPhone && ` ${w.contractorPhone}`}
                  {w.bondAmount !== null && ` · 보증금 ${formatWon(w.bondAmount)}`}
                  {w.bondExpiresOn && ` (증권 만료 ${w.bondExpiresOn})`}
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => open({ kind: "edit", id: w.id }, toInput(w))}
                    className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    고치기
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(w)}
                    disabled={busy}
                    className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                  >
                    지우기
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
