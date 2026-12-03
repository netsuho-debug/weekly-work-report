"use client";

// Design Ref: §1-2 보고 입력 화면 — 입력값을 한곳에 모아 두는 폼
// Plan SC: 작업 3(행 추가·삭제), 작업 4(입력 검사), 작업 5("작업 없음"), 작업 6(임시 저장)
//          작업 7(제출), 설계 점검(16) 보완: 이미 낸 보고를 처음 값으로 불러오고,
//          임시 저장본이 그보다 최근이면 "불러올까요?"라고 묻는다 (DESIGN §1-2)

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import ReportSection, { type TaskRow } from "./ReportSection";
import { formatAmountInput } from "@/lib/amount";
import {
  clearDraft,
  draftKey,
  isPristine,
  loadDraft,
  saveDraft,
  type Draft,
  type DraftSection,
} from "@/lib/draft";
import {
  MAX_TASKS_PER_SECTION,
  validateSection,
  type TaskField,
} from "@/lib/schema";
import type { SavedReport, SubmitBody, SubmitResponse } from "@/lib/report-api";
import type { ClaimResponse, ClaimView, WarrantyView } from "@/lib/warranty";
import { isCompletionTask } from "@/lib/warranty-match";
import Link from "next/link";
import WarrantyHint, { type DecideFn } from "./WarrantyHint";
import VoiceInput from "./VoiceInput";
import type { VoiceSections } from "@/lib/voice";

type SectionKey = "this" | "next";

type SectionState = {
  rows: TaskRow[];
  nextRowId: number;
  /** "작업 없음" 체크 여부. 체크하면 작업 행은 숨기고(내용은 보관) 0건으로 제출한다 */
  none: boolean;
};

type FormState = Record<SectionKey, SectionState> & {
  /** 제출 버튼을 눌렀는지 (눌렀으면 모든 오류를 보여 준다) */
  submitted: boolean;
  /**
   * 제출에 성공한 직후 true. 이 동안은 임시 저장을 멈춘다.
   * (제출한 내용이 임시 저장본으로 되살아나면 "제출하면 삭제" 규칙이 깨진다.) 사용자가 다시 고치면 풀린다.
   */
  draftSuspended: boolean;
};

const newRow = (id: number): TaskRow => ({
  id,
  values: { title: "", content: "", amount: "" },
  touched: {},
});

const initialState: FormState = {
  this: { rows: [newRow(0)], nextRowId: 1, none: false },
  next: { rows: [newRow(0)], nextRowId: 1, none: false },
  submitted: false,
  draftSuspended: false,
};

/** 이번 주는 금액 필수, 다음 주는 비워도 됨 */
const AMOUNT_REQUIRED: Record<SectionKey, boolean> = { this: true, next: false };

/** 화면 상태 → 임시 저장용 모양 (입력값과 "작업 없음"만 저장하고, 오류 표시 여부는 저장하지 않는다) */
function toDraft(state: FormState): Omit<Draft, "savedAt"> {
  const section = (s: SectionState): DraftSection => ({
    rows: s.rows.map((r) => ({ id: r.id, values: r.values })),
    none: s.none,
  });
  return { this: section(state.this), next: section(state.next) };
}

/** 임시 저장본 → 화면 상태 (행 번호가 겹치지 않게 다음 번호를 다시 계산한다) */
function fromDraftSection(d: DraftSection): SectionState {
  return {
    rows: d.rows.map((r) => ({ id: r.id, values: r.values, touched: {} })),
    nextRowId: Math.max(...d.rows.map((r) => r.id)) + 1,
    none: d.none,
  };
}

/** 이미 낸 보고 → 화면 상태. 작업이 0건("작업 없음")이면 빈 행 하나를 둔다 */
function fromSaved(saved: SavedReport): FormState {
  const section = (s: SavedReport["this"]): SectionState =>
    s.tasks.length === 0
      ? { rows: [newRow(0)], nextRowId: 1, none: s.none }
      : {
          rows: s.tasks.map((values, i) => ({ id: i, values, touched: {} })),
          nextRowId: s.tasks.length,
          none: s.none,
        };
  // 서버 보고와 똑같은 내용이므로 고치기 전까지는 임시 저장하지 않는다
  // (저장하면 다음에 열 때 "더 최근 임시 저장본"으로 잘못 보인다)
  return { ...initialState, this: section(saved.this), next: section(saved.next), draftSuspended: true };
}

/** 지난주 보고의 "다음 주 예정 작업" → 이번 주 작업 내용의 처음 값 (다음 주 예정 작업 구역은 빈 화면) */
export type CarryOver = {
  /** 불러온 지난주 표시 (예: "11-16 ~ 11-22") */
  fromLabel: string;
  /** 불러온 작업들. 금액이 "미정"이던 작업은 "" */
  tasks: { title: string; content: string; amount: string }[];
};

function fromCarry(carry: CarryOver): FormState {
  return {
    ...initialState,
    this: {
      rows: carry.tasks.map((values, i) => ({ id: i, values, touched: {} })),
      nextRowId: carry.tasks.length,
      none: false,
    },
    // 지난주 서버 내용 그대로이므로, 고치기 전까지는 임시 저장하지 않는다
    draftSuspended: true,
  };
}

const timeFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "numeric",
  minute: "2-digit",
});

/** 제출 진행 상태 */
type SubmitStatus =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "done"; isLate: boolean; at: number }
  | { kind: "error"; message: string; /** true 면 "다시 입장하기" 버튼을 함께 보여 준다 (입장 만료) */ needsLogin?: boolean };

type ReportFormProps = {
  /** 이번 주에 이미 낸 보고 (없으면 null) */
  saved: SavedReport | null;
  /** 이번 주 보고가 없을 때, 지난주에 적은 다음 주 예정 작업 (없으면 null) */
  carryOver: CarryOver | null;
  /** 내 청사 번호 (임시 저장 이름에 쓴다) */
  officeId: number;
  /** 이번 주 월요일 날짜 "YYYY-MM-DD" (임시 저장 이름에 쓴다) */
  weekStart: string;
  thisWeekDescription: string;
  nextWeekDescription: string;
  /** 2차 버전(하자보증): 내 청사의 만료 전 보증 건과 이번 주 청구 기록. 읽지 못했으면 null (알림 없이 동작) */
  warranty?: { items: WarrantyView[]; claims: ClaimView[]; today: string } | null;
};

const subscribeNothing = () => () => {};

/**
 * 임시 저장본을 읽어서 안쪽 폼에 넘겨 주는 바깥 껍데기.
 * 저장본은 브라우저에만 있어서 서버가 만든 첫 화면에는 없다. 그래서 "열린 뒤에" 읽는다.
 * (useSyncExternalStore: 서버 첫 화면은 '저장본 없음'으로 그리고, 브라우저에서 실제 값으로 바꿔 그린다)
 * 저장본이 바뀌어 읽히면 key 가 달라져 안쪽 폼이 새로 시작하므로, 처음 값으로 저장본을 바로 쓸 수 있다.
 */
export default function ReportForm(props: ReportFormProps) {
  const storageKey = draftKey(props.officeId, props.weekStart);
  const clientReady = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const rawDraft = useSyncExternalStore(
    subscribeNothing,
    () => {
      try {
        return window.localStorage.getItem(storageKey);
      } catch {
        return null;
      }
    },
    () => null,
  );
  // 저장본의 모양을 검사해서 읽는다. 올바르지 않으면 없는 것으로 본다
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rawDraft 가 바뀔 때만 다시 읽으면 된다
  const initialDraft = useMemo(() => (clientReady ? loadDraft(storageKey) : null), [clientReady, rawDraft, storageKey]);

  return (
    <ReportFormInner
      key={`${clientReady ? "client" : "server"}:${storageKey}`}
      {...props}
      initialDraft={initialDraft}
      clientReady={clientReady}
    />
  );
}

type ReportFormInnerProps = ReportFormProps & {
  /** 시작할 때 불러올 임시 저장본 (없으면 null) */
  initialDraft: Draft | null;
  /** 브라우저에서 열린 뒤인지. 그 전에는 저장하지 않는다(빈 화면이 옛 저장본을 덮어쓰지 않도록) */
  clientReady: boolean;
};

function ReportFormInner({
  saved,
  carryOver,
  officeId,
  weekStart,
  thisWeekDescription,
  nextWeekDescription,
  initialDraft,
  clientReady,
  warranty = null,
}: ReportFormInnerProps) {
  const router = useRouter();
  const storageKey = draftKey(officeId, weekStart);
  /**
   * 처음 값: 이미 낸 이번 주 보고 → 그것
   *          없으면 지난주에 적은 다음 주 예정 작업 → 이번 주 작업 내용으로 불러오기 (제출 전까지 저장 안 됨)
   *          그것도 없으면 빈 화면
   * (작성 중이던 임시 저장본이 있으면 아래 draftUse 규칙대로 그것이 우선이다)
   */
  const baseState = saved ? fromSaved(saved) : carryOver ? fromCarry(carryOver) : initialState;
  /**
   * 임시 저장본을 어떻게 다룰지 (DESIGN §1-2)
   * - 낸 보고가 없음 → 바로 불러온다
   * - 낸 보고보다 최근 → "불러올까요?"라고 묻는다 (답하기 전에는 낸 보고를 보여 준다)
   * - 낸 보고보다 오래됨 → 이미 제출된 옛 내용이므로 쓰지 않는다
   */
  const draftUse: "restore" | "ask" | "ignore" =
    initialDraft === null ? "ignore" : saved === null ? "restore" : initialDraft.savedAt > saved.submittedAt ? "ask" : "ignore";

  const [state, setState] = useState<FormState>(() =>
    initialDraft && draftUse === "restore"
      ? {
          ...initialState,
          this: fromDraftSection(initialDraft.this),
          next: fromDraftSection(initialDraft.next),
        }
      : baseState,
  );
  /** 불러올지 묻고 있는 임시 저장본 */
  const [pendingDraft, setPendingDraft] = useState<Draft | null>(draftUse === "ask" ? initialDraft : null);

  // 오래된 임시 저장본은 지운다 (브라우저에서 열린 뒤에만)
  useEffect(() => {
    if (clientReady && draftUse === "ignore" && initialDraft) clearDraft(storageKey);
  }, [clientReady, draftUse, initialDraft, storageKey]);

  // ── 임시 저장 (작업 6) ─────────────────────────────────────────────
  /** 이전 저장본을 불러왔다면 그 저장 시각 */
  const [restoredAt, setRestoredAt] = useState<number | null>(draftUse === "restore" ? (initialDraft?.savedAt ?? null) : null);
  /** 마지막으로 저장한 시각 */
  const [savedAt, setSavedAt] = useState<number | null>(null);
  /** 브라우저가 저장을 막았는지 */
  const [saveFailed, setSaveFailed] = useState(false);
  const latestState = useRef(state);
  /** 제출 진행 상태 */
  const [submitStatus, setSubmitStatus] = useState<SubmitStatus>({ kind: "idle" });

  // ── 2차 버전: 하자 청구 알림 (PRD-v2-warranty.md must 2) ──────────
  /** 이번 주에 남긴 청구 결정 (고르면 바로 서버에 기록하고 여기에도 반영한다) */
  const [claims, setClaims] = useState<ClaimView[]>(warranty?.claims ?? []);
  /** 지금 기록 중인 보증 건 번호 */
  const [claimPending, setClaimPending] = useState<number | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  const decide: DecideFn = async (warrantyId, taskTitle, amount, decision) => {
    setClaimPending(warrantyId);
    setClaimError(null);
    try {
      const res = await fetch("/api/warranty/claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ warrantyId, taskTitle, amount, decision }),
      });
      const data = (await res.json().catch(() => null)) as ClaimResponse | null;
      if (data?.ok) {
        const saved = data.claim;
        setClaims((prev) => [...prev.filter((c) => c.id !== saved.id), saved]);
      } else {
        setClaimError(data?.message ?? "청구 여부를 기록하지 못했습니다. 잠시 후 다시 눌러 주세요.");
      }
    } catch {
      setClaimError("청구 여부를 기록하지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.");
    } finally {
      setClaimPending(null);
    }
  };

  const hintFor = (row: TaskRow) =>
    warranty && warranty.items.length > 0 ? (
      <WarrantyHint
        title={row.values.title}
        content={row.values.content}
        amount={row.values.amount}
        warranties={warranty.items}
        claims={claims}
        pending={claimPending}
        today={warranty.today}
        onDecide={decide}
      />
    ) : null;

  /** 제출 뒤 "대장에 등록할까요?" 후보: 이번 주 작업 중 공사 완료로 보이고, 같은 이름의 보증 건이 아직 없는 것 */
  const registerCandidates =
    warranty && !state.this.none
      ? state.this.rows.filter(
          (r) =>
            r.values.title.trim() !== "" &&
            isCompletionTask(`${r.values.title} ${r.values.content}`) &&
            !warranty.items.some((w) => w.title === r.values.title.trim()),
        )
      : [];

  /** 사용자가 내용을 고쳤을 때: 지난 제출 결과 문구를 치운다 (임시 저장 재개는 updateSection 이 한다) */
  function afterEdit() {
    // 묻는 중에 낸 보고를 고치기 시작하면 "아니오"로 본다 (곧 이 내용이 임시 저장본을 덮어쓴다)
    setPendingDraft(null);
    setSubmitStatus((prev) => (prev.kind === "done" || prev.kind === "error" ? { kind: "idle" } : prev));
  }

  // 입력이 바뀌고 0.4초 쉬면 저장한다 (글자마다 저장하지 않도록).
  // 아무것도 안 적은 상태가 되면 저장본을 지운다.
  useEffect(() => {
    latestState.current = state;
    if (!clientReady) return;
    // 제출에 성공한 직후에는 저장하지 않는다 (제출한 내용이 임시 저장본으로 되살아나면 안 된다)
    if (state.draftSuspended) return;
    const timer = setTimeout(() => {
      const draft = toDraft(state);
      if (isPristine(draft)) {
        clearDraft(storageKey);
        setSavedAt(null);
        return;
      }
      const now = Date.now();
      if (saveDraft(storageKey, { ...draft, savedAt: now })) {
        setSavedAt(now);
        setSaveFailed(false);
      } else {
        setSaveFailed(true);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [state, clientReady, storageKey]);

  // 창을 닫거나 다른 페이지로 갈 때, 기다리던 저장을 바로 끝낸다
  useEffect(() => {
    if (!clientReady) return;
    const flush = () => {
      if (latestState.current.draftSuspended) return;
      const draft = toDraft(latestState.current);
      if (!isPristine(draft)) saveDraft(storageKey, { ...draft, savedAt: Date.now() });
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [clientReady, storageKey]);

  /** "처음부터 다시 쓰기": 불러온 임시 저장본을 버리고 처음 값(낸 보고 또는 빈 화면)으로 돌아간다 */
  function discardDraft() {
    clearDraft(storageKey);
    setState(baseState);
    setRestoredAt(null);
    setSavedAt(null);
  }

  /** 묻는 중인 임시 저장본: [불러오기] */
  function acceptPendingDraft() {
    if (!pendingDraft) return;
    setState({
      ...initialState,
      this: fromDraftSection(pendingDraft.this),
      next: fromDraftSection(pendingDraft.next),
    });
    setRestoredAt(pendingDraft.savedAt);
    setPendingDraft(null);
  }

  /** 묻는 중인 임시 저장본: [아니오] → 낸 보고를 그대로 보여 주고 임시 저장본은 지운다 */
  function rejectPendingDraft() {
    clearDraft(storageKey);
    setPendingDraft(null);
  }

  /**
   * 한 구역의 상태를 바꾼다.
   * isEdit: 사용자가 내용을 실제로 고친 경우 true (임시 저장을 다시 켠다). 칸을 떠난 것(blur)은 false.
   */
  function updateSection(key: SectionKey, fn: (s: SectionState) => SectionState, isEdit = true) {
    setState((prev) => ({
      ...prev,
      [key]: fn(prev[key]),
      draftSuspended: isEdit ? false : prev.draftSuspended,
    }));
  }

  /** 한 작업 행을 바꾼다 */
  function updateRow(key: SectionKey, rowId: number, fn: (r: TaskRow) => TaskRow, isEdit = true) {
    updateSection(
      key,
      (s) => ({
        ...s,
        rows: s.rows.map((r) => (r.id === rowId ? fn(r) : r)),
      }),
      isEdit,
    );
  }

  const handlers = (key: SectionKey) => ({
    onToggleNone: (checked: boolean) => {
      afterEdit();
      updateSection(key, (s) => ({ ...s, none: checked }));
    },
    onAdd: () => {
      afterEdit();
      updateSection(key, (s) =>
        s.rows.length >= MAX_TASKS_PER_SECTION
          ? s
          : { ...s, rows: [...s.rows, newRow(s.nextRowId)], nextRowId: s.nextRowId + 1 },
      );
    },
    onRemove: (rowId: number) => {
      afterEdit();
      updateSection(key, (s) =>
        s.rows.length <= 1 ? s : { ...s, rows: s.rows.filter((r) => r.id !== rowId) },
      );
    },
    onChange: (rowId: number, field: TaskField, value: string) => {
      afterEdit();
      updateRow(key, rowId, (r) => ({ ...r, values: { ...r.values, [field]: value } }));
    },
    onBlur: (rowId: number, field: TaskField) =>
      updateRow(
        key,
        rowId,
        (r) => ({
          ...r,
          // 금액 칸을 떠날 때 쉼표를 넣어 "1,500,000" 모양으로 다듬는다
          values:
            field === "amount" ? { ...r.values, amount: formatAmountInput(r.values.amount) } : r.values,
          touched: { ...r.touched, [field]: true },
        }),
        false, // 칸을 떠난 것만으로는 "고친 것"이 아니다
      ),
  });

  /**
   * 음성 입력 [입력 칸에 넣기]: 정리된 작업을 각 구역의 기존 작업 뒤에 추가한다 (기존 내용은 지우지 않음).
   * 아무것도 안 적힌 빈 행은 채워 넣는 자리로 보고 치운다. 구역당 20건을 넘는 것은 넣지 않는다.
   * 작업이 들어가는 구역은 "작업 없음" 체크를 푼다.
   */
  function applyVoice(sections: VoiceSections): { added: number; dropped: number } {
    let added = 0;
    let dropped = 0;
    const merge = (s: SectionState, tasks: VoiceSections["this"]): SectionState => {
      const kept = s.rows.filter((r) => Object.values(r.values).some((v) => v.trim() !== ""));
      const take = tasks.slice(0, Math.max(0, MAX_TASKS_PER_SECTION - kept.length));
      added += take.length;
      dropped += tasks.length - take.length;
      if (take.length === 0) return s;
      return {
        rows: [...kept, ...take.map((values, i) => ({ id: s.nextRowId + i, values, touched: {} }))],
        nextRowId: s.nextRowId + take.length,
        none: false,
      };
    };
    afterEdit();
    setState({ ...state, this: merge(state.this, sections.this), next: merge(state.next, sections.next), draftSuspended: false });
    return { added, dropped };
  }

  /** 지금 입력된 모든 작업에서 오류가 있는 칸을 순서대로 모은다 */
  function collectInvalid(): { key: SectionKey; rowId: number; field: TaskField }[] {
    const found: { key: SectionKey; rowId: number; field: TaskField }[] = [];
    for (const key of ["this", "next"] as const) {
      const { rows, none } = state[key];
      // "작업 없음"이 체크된 구역은 검사하지 않는다 (validateSection 이 0건으로 통과시킴)
      const v = validateSection({ none, tasks: rows.map((r) => r.values) }, AMOUNT_REQUIRED[key]);
      if (!v.ok) {
        v.rowErrors.forEach((errors, i) => {
          for (const field of Object.keys(errors) as TaskField[]) {
            found.push({ key, rowId: rows[i].id, field });
          }
        });
      }
    }
    return found;
  }

  const invalid = collectInvalid();

  /** 구역 하나를 서버로 보낼 모양으로 바꾼다. "작업 없음"이면 작업 행은 보내지 않는다 (DESIGN §1-2) */
  function toSectionBody(s: SectionState): SubmitBody["this"] {
    return { none: s.none, tasks: s.none ? [] : s.rows.map((r) => r.values) };
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitStatus.kind === "submitting") return; // 두 번 눌러도 한 번만 보낸다
    setState((prev) => ({ ...prev, submitted: true }));

    // 오류가 있으면 첫 번째 오류 칸으로 이동한다
    const first = invalid[0];
    if (first) {
      document.getElementById(`${first.key}-${first.rowId}-${first.field}`)?.focus();
      return;
    }

    setSubmitStatus({ kind: "submitting" });
    const body: SubmitBody = {
      weekStart,
      this: toSectionBody(state.this),
      next: toSectionBody(state.next),
    };
    try {
      const res = await fetch("/api/report", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      // 서버가 JSON 이 아닌 응답(504·413 등)을 줄 수도 있다. 그때는 상태 번호로 쉬운 안내를 만든다
      let data: SubmitResponse | null = null;
      try {
        data = (await res.json()) as SubmitResponse;
      } catch {
        data = null;
      }
      if (data === null) {
        setSubmitStatus({
          kind: "error",
          message:
            res.status === 413
              ? "보낼 내용이 너무 큽니다. 작업 내용을 줄여서 다시 제출해 주세요."
              : "서버가 응답하지 못했습니다. 작성 내용은 이 브라우저에 임시 저장되어 있으니, 잠시 후 다시 제출해 주세요.",
        });
        return;
      }
      if (!data.ok && data.code === "unauthorized") {
        // 쿠키가 만료됐거나 접속 코드가 바뀐 경우: 문구만 보여 주면 막다른 길이 되므로 입장 화면으로 가는 버튼을 함께 보여 준다
        setSubmitStatus({
          kind: "error",
          message: "입장이 만료되었습니다. 작성 내용은 이 브라우저에 임시 저장되어 있으니, 다시 입장하면 이어서 제출할 수 있습니다.",
          needsLogin: true,
        });
        return;
      }
      if (data.ok) {
        // 제출 성공: 임시 저장본을 지우고, 사용자가 다시 고치기 전까지 임시 저장을 멈춘다 (PRD 5장)
        setState((prev) => ({ ...prev, draftSuspended: true }));
        clearDraft(storageKey);
        setSavedAt(null);
        setRestoredAt(null);
        setPendingDraft(null);
        setSubmitStatus({ kind: "done", isLate: data.isLate, at: new Date(data.submittedAt).getTime() });
        // 위쪽 "현재 상태" 표시를 새 제출 기준으로 다시 그린다 (입력한 내용은 그대로 남는다)
        router.refresh();
      } else if (data.code === "week_changed" && data.currentWeekStart) {
        // 화면을 연 채로 주차가 바뀐 경우: 작성 내용을 "새 주차" 임시 저장으로 옮기고 화면을 새로 그린다.
        // (이름에 주차가 들어 있어서, 그냥 새로고침하면 새 주차의 빈 폼이 열리고 작성 내용은 잃는다)
        // 낸 보고를 불러만 둔 상태(draftSuspended)이거나 아무것도 안 적었으면 옮길 내용이 없다.
        const draft = toDraft(state);
        if (!state.draftSuspended && !isPristine(draft)) {
          saveDraft(draftKey(officeId, data.currentWeekStart), { ...draft, savedAt: Date.now() });
        }
        clearDraft(storageKey);
        // 새로 그려지기 전에 창을 닫아도 옛 주차 이름으로 다시 저장되지 않게 임시 저장을 멈춘다
        setState((prev) => ({ ...prev, draftSuspended: true }));
        setSubmitStatus({ kind: "error", message: data.message });
        router.refresh();
      } else {
        setSubmitStatus({ kind: "error", message: data.message });
      }
    } catch {
      // 인터넷이 끊겼거나 서버가 응답하지 않은 경우. 작성 내용은 임시 저장본으로 남아 있다
      setSubmitStatus({
        kind: "error",
        message: "서버에 연결하지 못했습니다. 작성 내용은 이 브라우저에 임시 저장되어 있으니, 연결을 확인한 뒤 다시 제출해 주세요.",
      });
    }
  }

  return (
    <form className="space-y-3 sm:space-y-4" aria-label="주간 보고 입력" onSubmit={handleSubmit} noValidate>
      {pendingDraft !== null && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-300 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200"
        >
          <span>
            제출한 보고보다 더 최근에 작성하던 임시 저장본이 있습니다. ({timeFormat.format(pendingDraft.savedAt)} 저장)
            임시 저장본을 불러올까요?
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={acceptPendingDraft}
              className="rounded-md bg-brand px-2 py-1 text-xs font-semibold text-white hover:bg-brand-dark"
            >
              불러오기
            </button>
            <button
              type="button"
              onClick={rejectPendingDraft}
              className="rounded-md border border-blue-400 px-2 py-1 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-900"
            >
              아니오 (제출한 보고 보기)
            </button>
          </span>
        </div>
      )}

      {/* (디자인 4차) "이번 주에 제출한 보고를 불러왔습니다" 상자는 머리띠의 "제출 완료" 표시와 겹쳐서 없앴다.
          "다시 제출하면 덮어씁니다" 안내는 아래 제출 버튼 밑 한 줄로 옮겼다. */}

      {/* 지난주 보고의 "다음 주 예정 작업"을 이번 주 작업 내용으로 불러온 경우 (저장·제출은 아직 안 된 상태) */}
      {saved === null && carryOver !== null && restoredAt === null && submitStatus.kind !== "done" && (
        <p role="status" className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm text-zinc-700">
          지난주({carryOver.fromLabel}) 보고에 적은 다음 주 예정 작업 {carryOver.tasks.length}건을 이번 주 작업 내용으로
          불러왔습니다. 아직 제출되지 않았으니 내용과 금액을 확인한 뒤 제출해 주세요.
          {carryOver.tasks.some((t) => t.amount === "") && " 금액이 '미정'이던 작업은 금액을 채워야 제출할 수 있습니다."}
        </p>
      )}

      {restoredAt !== null && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-300 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200"
        >
          <span>이전에 작성하던 내용을 불러왔습니다. ({timeFormat.format(restoredAt)} 저장)</span>
          <button
            type="button"
            onClick={discardDraft}
            className="rounded-md border border-blue-400 px-2 py-1 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-900"
          >
            {saved ? "제출한 보고로 되돌리기" : "처음부터 다시 쓰기"}
          </button>
        </div>
      )}

      <VoiceInput onApply={applyVoice} />

      <ReportSection
        sectionKey="this"
        title="이번 주 작업 내용"
        description={thisWeekDescription}
        amountRequired={AMOUNT_REQUIRED.this}
        rows={state.this.rows}
        none={state.this.none}
        showAllErrors={state.submitted}
        renderAfterRow={hintFor}
        {...handlers("this")}
      />
      <ReportSection
        sectionKey="next"
        title="다음 주 예정 작업"
        description={nextWeekDescription}
        amountRequired={AMOUNT_REQUIRED.next}
        rows={state.next.rows}
        none={state.next.none}
        showAllErrors={state.submitted}
        renderAfterRow={hintFor}
        {...handlers("next")}
      />

      {claimError && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {claimError}
        </p>
      )}

      {/* 제출 뒤: 공사 완료로 보이는 작업을 하자보증 대장에 등록하자고 제안한다 (저절로 등록하지 않는다 — PRD must 1) */}
      {submitStatus.kind === "done" && registerCandidates.length > 0 && (
        <div role="status" className="space-y-2 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm">
          <p className="font-semibold">하자보증 대장에 등록할까요?</p>
          <p className="text-xs text-zinc-500">공사를 마친 것으로 보이는 작업입니다. 등록해 두면 보증 만료 전에 알려 주고, 나중에 하자가 생기면 청구 대상인지 알려 줍니다.</p>
          <ul className="space-y-1.5">
            {registerCandidates.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{r.values.title}</span>
                <Link
                  href={`/warranty?title=${encodeURIComponent(r.values.title.trim())}&content=${encodeURIComponent(r.values.content.trim().slice(0, 500))}`}
                  className="shrink-0 rounded-md border border-brand px-2.5 py-1 text-xs font-semibold text-brand hover:bg-blue-50"
                >
                  대장에 등록
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 제출 막대: 휴대폰에서 긴 보고를 쓰다가도 바로 제출할 수 있게 화면 아래에 붙어 있다 (디자인 4차) */}
      <div className="sticky bottom-0 -mx-4 space-y-1.5 border-t border-zinc-200 bg-white/95 px-4 pb-4 pt-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border sm:px-6">
        <button
          type="submit"
          disabled={submitStatus.kind === "submitting"}
          className="w-full rounded-lg bg-brand px-4 py-3 text-base font-semibold text-white hover:bg-brand-dark disabled:cursor-wait disabled:opacity-60"
        >
          {submitStatus.kind === "submitting" ? "제출하는 중..." : "제출하기"}
        </button>

        {/* 제출 결과: 서버 응답이 있으면 그것을, 없으면 입력 검사 상태를 보여 준다 */}
        {submitStatus.kind === "done" ? (
          <p
            role="alert"
            className="text-sm font-medium text-green-700 dark:text-green-400"
          >
            {/* 마감 뒤에 낸 보고도 "제출 완료"로 안내한다 */}
            {`제출 완료했습니다. (${timeFormat.format(submitStatus.at)})`}{" "}
            고쳐서 다시 제출하면 기존 보고를 덮어씁니다.
          </p>
        ) : submitStatus.kind === "error" ? (
          <div role="alert" className="space-y-2">
            <p className="text-sm font-medium text-red-600">{submitStatus.message}</p>
            {submitStatus.needsLogin && (
              <button
                type="button"
                onClick={() => router.replace("/")}
                className="rounded-md border border-red-400 px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
              >
                다시 입장하기
              </button>
            )}
          </div>
        ) : (
          state.submitted &&
          invalid.length > 0 && (
            <p role="alert" className="text-sm font-medium text-red-600">
              입력을 확인해 주세요. 고쳐야 할 칸이 {invalid.length}곳 있습니다.
            </p>
          )
        )}

        <p role="status" id="draft-status" className="text-xs text-zinc-500">
          {saveFailed
            ? "이 브라우저에서는 임시 저장을 사용할 수 없습니다. 창을 닫으면 작성 내용이 사라집니다."
            : savedAt !== null
              ? `임시 저장됨 ✓ (${timeFormat.format(savedAt)})`
              : "작성 내용은 이 브라우저에 자동으로 임시 저장됩니다."}
          {/* 이미 낸 보고가 있으면, 다시 제출할 때 덮어쓴다는 것만 덧붙인다 */}
          {saved !== null && submitStatus.kind !== "done" && " · 다시 제출하면 기존 보고를 덮어씁니다."}
        </p>
        {/* (디자인 4차) "제출 마감은 화 15:00입니다…" 줄은 머리띠의 마감 안내와 겹쳐서 없앴다 */}
      </div>
    </form>
  );
}
