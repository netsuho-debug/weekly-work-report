// 음성으로 보고 입력 — 화면과 서버가 함께 쓰는 약속 (모양·한도)
//  - 말은 브라우저의 음성 인식(크롬·삼성인터넷·사파리 내장)이 글자로 바꾼다 (2026-12-03 사용자 결정: 브라우저 받아쓰기).
//  - 바뀐 글자만 서버(/api/report/voice)로 보내고, 서버가 AI 로 "이번 주 / 다음 주 · 작업명 · 내용 · 금액"으로 나눈다.
//  - 정리 결과는 미리보기로 보여 주고, [입력 칸에 넣기]를 눌러야 기존 작업 뒤에 추가된다 (사용자 결정: 미리보기 후 추가).

import type { TaskInput } from "./schema";

/** 한 번에 정리할 수 있는 받아쓴 글자 수 (약 5~6분 분량) */
export const VOICE_TEXT_MAX = 3000;

export type VoiceSections = { this: TaskInput[]; next: TaskInput[] };

export type VoiceResponse =
  | { ok: true; sections: VoiceSections; notes: string[] }
  | {
      ok: false;
      code: "unauthorized" | "invalid" | "too_many" | "ai_failed" | "not_configured" | "forbidden";
      message: string;
    };
