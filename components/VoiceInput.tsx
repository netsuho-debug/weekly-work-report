"use client";

// 음성으로 보고 입력 (보고 입력 화면 위쪽)
//  1) [말하기 시작] → 브라우저 내장 음성 인식이 말을 글자로 받아쓴다 (크롬·삼성인터넷·사파리)
//     지원하지 않는 브라우저에서는 휴대폰 키보드의 마이크 버튼으로 받아 적거나 직접 적어도 된다.
//  2) [AI로 정리하기] → 받아쓴 글자만 서버로 보내 "이번 주 / 다음 주 · 작업명 · 내용 · 금액"으로 나눈다
//  3) 미리보기를 확인하고 [입력 칸에 넣기]를 누르면 기존 작업 뒤에 추가된다 (제출은 직접)

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { VOICE_TEXT_MAX, type VoiceResponse, type VoiceSections } from "@/lib/voice";
import { PANEL } from "./PageShell";

// ── 브라우저 음성 인식(Web Speech API)의 필요한 부분만 적은 모양 ──
type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: { length: number; [i: number]: RecognitionResult } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionCtor = new () => Recognition;

function getRecognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const subscribeNothing = () => () => {};

type Phase =
  | { kind: "idle" }
  | { kind: "organizing" }
  | { kind: "preview"; sections: VoiceSections; notes: string[] };

type VoiceInputProps = {
  /** [입력 칸에 넣기]: 정리된 작업을 각 구역 뒤에 추가한다. 넣은 건수(20건 한도로 잘린 것 제외)를 돌려준다 */
  onApply: (sections: VoiceSections) => { added: number; dropped: number };
};

export default function VoiceInput({ onApply }: VoiceInputProps) {
  /** 이 브라우저가 음성 인식을 지원하는지 (서버 첫 화면에서는 모름 → false) */
  const supported = useSyncExternalStore(subscribeNothing, () => getRecognitionCtor() !== null, () => false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  /** 말하는 중 아직 확정되지 않은 글자 (회색으로 보여 준다) */
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<string | null>(null);

  const recRef = useRef<Recognition | null>(null);
  /** 사용자가 [멈추기]를 누르기 전까지 계속 듣고 싶은지 (조용하면 브라우저가 스스로 끝내므로 다시 켠다) */
  const wantRef = useRef(false);
  /** 켜자마자 바로 끝나는 일이 되풀이되면(마이크 문제 등) 다시 켜기를 멈춘다 */
  const quickEndsRef = useRef(0);
  const startedAtRef = useRef(0);

  // 화면을 떠나면 마이크를 끈다
  useEffect(() => () => {
    wantRef.current = false;
    recRef.current?.abort();
  }, []);

  function startListening() {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    setError(null);
    setApplied(null);
    const rec = new Ctor();
    rec.lang = "ko-KR";
    // 안드로이드 크롬은 continuous 모드에서 같은 글자를 되풀이해 받아쓰는 문제가 있어, 한 마디씩 듣고 다시 켠다
    rec.continuous = !/Android/i.test(navigator.userAgent);
    rec.interimResults = true;
    rec.onresult = (e) => {
      let pending = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const said = r[0].transcript.trim();
          if (said) setText((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${said}`.slice(0, VOICE_TEXT_MAX));
        } else {
          pending += r[0].transcript;
        }
      }
      setInterim(pending);
      quickEndsRef.current = 0;
    };
    rec.onerror = (e) => {
      // 조용히 있었던 것(no-speech)·스스로 멈춘 것(aborted)은 오류가 아니다
      if (e.error === "no-speech" || e.error === "aborted") return;
      wantRef.current = false;
      setError(
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "마이크 사용이 막혀 있습니다. 주소창 옆 자물쇠(설정)에서 마이크를 허용한 뒤 다시 눌러 주세요."
          : e.error === "network"
            ? "음성 인식 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요."
            : e.error === "audio-capture"
              ? "마이크를 찾지 못했습니다. 마이크가 연결되어 있는지 확인해 주세요."
              : "음성 인식이 멈췄습니다. 다시 눌러 주세요.",
      );
    };
    rec.onend = () => {
      setInterim("");
      if (wantRef.current) {
        quickEndsRef.current = Date.now() - startedAtRef.current < 1000 ? quickEndsRef.current + 1 : 0;
        if (quickEndsRef.current < 5) {
          try {
            startedAtRef.current = Date.now();
            rec.start();
            return;
          } catch {
            // 다시 켜지 못하면 아래에서 멈춘 것으로 처리한다
          }
        }
      }
      wantRef.current = false;
      recRef.current = null;
      setListening(false);
    };
    recRef.current = rec;
    wantRef.current = true;
    quickEndsRef.current = 0;
    try {
      startedAtRef.current = Date.now();
      rec.start();
      setListening(true);
    } catch {
      wantRef.current = false;
      recRef.current = null;
      setError("음성 인식을 시작하지 못했습니다. 잠시 후 다시 눌러 주세요.");
    }
  }

  function stopListening() {
    wantRef.current = false;
    recRef.current?.stop();
  }

  async function organize() {
    if (listening) stopListening();
    const body = text.trim();
    if (!body) {
      setError("정리할 내용이 없습니다. 먼저 말하거나 적어 주세요.");
      return;
    }
    setError(null);
    setPhase({ kind: "organizing" });
    try {
      const res = await fetch("/api/report/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: body }),
      });
      const data = (await res.json().catch(() => null)) as VoiceResponse | null;
      if (data?.ok) {
        setPhase({ kind: "preview", sections: data.sections, notes: data.notes });
      } else {
        setPhase({ kind: "idle" });
        setError(data?.message ?? "내용을 정리하지 못했습니다. 잠시 후 다시 눌러 주세요.");
      }
    } catch {
      setPhase({ kind: "idle" });
      setError("서버에 연결하지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.");
    }
  }

  function apply() {
    if (phase.kind !== "preview") return;
    const { added, dropped } = onApply(phase.sections);
    setApplied(
      `${added}건을 입력 칸에 넣었습니다. 내용과 금액을 확인한 뒤 제출해 주세요.` +
        (dropped > 0 ? ` (구역당 20건 한도를 넘어 ${dropped}건은 넣지 못했습니다)` : ""),
    );
    setPhase({ kind: "idle" });
    setText("");
  }

  if (!open) {
    return (
      <div className={`${PANEL} flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6`}>
        <p className="text-sm text-zinc-600">
          {applied ?? "말로 불러 주면 AI가 이번 주·다음 주 작업으로 나눠 입력 칸을 채워 줍니다."}
        </p>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setApplied(null);
          }}
          className="shrink-0 rounded-lg border border-brand px-3 py-2 text-sm font-semibold text-brand hover:bg-blue-50"
        >
          🎤 음성으로 입력
        </button>
      </div>
    );
  }

  const busy = phase.kind === "organizing";

  return (
    <section aria-labelledby="voice-heading" className={`${PANEL} space-y-3 px-4 py-4 sm:px-6 sm:py-5`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="voice-heading" className="text-base font-bold sm:text-lg">
          음성으로 입력
        </h2>
        <button
          type="button"
          onClick={() => {
            stopListening();
            setOpen(false);
            setPhase({ kind: "idle" });
            setError(null);
          }}
          className="rounded-md px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-100"
        >
          닫기
        </button>
      </div>

      <p className="text-xs text-zinc-500 sm:text-sm">
        예) &ldquo;이번 주에 본관 옥상 방수 보수를 했고 150만 원 들었습니다. 다음 주에는 지하 주차장 조명 교체를 할
        예정입니다.&rdquo; 말한 내용은 글자로 바뀐 뒤 정리를 위해 AI 서비스로 보내집니다.{" "}
        <strong className="font-semibold text-zinc-700">개인 이름·연락처는 말하지 마세요.</strong>
      </p>

      {phase.kind !== "preview" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {supported ? (
              listening ? (
                <button
                  type="button"
                  onClick={stopListening}
                  className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
                >
                  ■ 멈추기
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startListening}
                  disabled={busy}
                  className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
                >
                  🎤 {text ? "이어서 말하기" : "말하기 시작"}
                </button>
              )
            ) : (
              <p className="text-xs text-zinc-600">
                이 브라우저는 음성 인식을 지원하지 않습니다. 휴대폰 키보드의 🎤 버튼으로 아래 칸에 받아 적거나 직접 적어
                주세요. (크롬·삼성인터넷·사파리에서는 바로 말할 수 있습니다)
              </p>
            )}
            {listening && (
              <span role="status" className="flex items-center gap-1.5 text-sm font-medium text-red-600">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" aria-hidden />
                듣는 중…
              </span>
            )}
          </div>

          <label className="block">
            <span className="sr-only">받아쓴 내용</span>
            <textarea
              value={listening && interim ? `${text}${text ? " " : ""}${interim}` : text}
              onChange={(e) => setText(e.target.value.slice(0, VOICE_TEXT_MAX))}
              readOnly={listening}
              rows={5}
              placeholder="말한 내용이 여기에 적힙니다. 잘못 받아쓴 글자는 고쳐도 됩니다."
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm read-only:bg-zinc-50"
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">
              {text.length.toLocaleString("en-US")} / {VOICE_TEXT_MAX.toLocaleString("en-US")}자
              {text && !listening && (
                <button type="button" onClick={() => setText("")} className="ml-2 underline hover:text-zinc-700">
                  지우기
                </button>
              )}
            </span>
            <button
              type="button"
              onClick={organize}
              disabled={busy || !text.trim()}
              className="rounded-lg border border-brand px-4 py-2.5 text-sm font-semibold text-brand hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? "AI가 정리하는 중…" : "AI로 정리하기"}
            </button>
          </div>
        </>
      )}

      {phase.kind === "preview" && (
        <div className="space-y-3">
          {(
            [
              ["this", "이번 주 작업 내용"],
              ["next", "다음 주 예정 작업"],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="space-y-1.5">
              <h3 className="text-sm font-bold">
                {label} <span className="font-normal text-zinc-500">({phase.sections[key].length}건)</span>
              </h3>
              {phase.sections[key].length === 0 ? (
                <p className="text-xs text-zinc-500">없음 (이 구역에는 넣지 않습니다)</p>
              ) : (
                <ul className="space-y-1.5">
                  {phase.sections[key].map((t, i) => (
                    <li key={i} className="rounded-lg bg-zinc-50 px-3 py-2 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-semibold">{t.title || "(작업명 없음)"}</span>
                        <span className={t.amount ? "text-zinc-800" : key === "this" ? "text-red-600" : "text-zinc-500"}>
                          {t.amount ? `${t.amount}원` : key === "this" ? "금액 입력 필요" : "미정"}
                        </span>
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap text-zinc-600">{t.content || "(내용 없음)"}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {phase.notes.map((n) => (
            <p key={n} className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {n}
            </p>
          ))}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setPhase({ kind: "idle" })}
              className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-semibold hover:bg-zinc-50"
            >
              받아쓴 내용 고치기
            </button>
            <button
              type="button"
              onClick={apply}
              className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              입력 칸에 넣기
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
