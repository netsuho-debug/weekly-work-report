// OpenAI 호출 공통 코드 (서버 전용). 보증서 읽기(/api/warranty/scan)·공종 추정(/api/warranty/guess)이 함께 쓴다.
//  - API 키는 서버에서만 읽는다 (.env 의 OPENAI_API_KEY, 배포 환경은 Vercel 환경 변수).
//  - 답은 정해진 JSON 모양(json_schema, strict)으로만 받는다. 모양 검사는 부르는 쪽이 zod 로 한 번 더 한다.
//  - 로그에는 오류 종류만 남긴다 (보낸 내용·받은 내용·키는 남기지 않음).

import "server-only";

/** 배포 환경에 키가 등록되어 있는지 (2026-12-03: Vercel 환경 변수 누락으로 보증서 읽기가 모두 실패한 일이 있었다) */
export function hasOpenAiKey(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

type AskOptions = {
  /** 로그 앞머리 (예: "[POST /api/warranty/scan]") */
  tag: string;
  model: string;
  timeoutMs: number;
  /** gpt-5 계열은 temperature 를 바꿀 수 없어 비워 둔다 */
  temperature?: number;
  messages: unknown[];
  schemaName: string;
  /** 답의 JSON Schema (strict 모드에 맞게 additionalProperties: false, required 전부) */
  schema: Record<string, unknown>;
};

/** OpenAI 에 묻고 답 JSON 을 돌려준다. 키가 없거나, 거절·시간 초과·모양이 깨진 답이면 null */
export async function askOpenAiJson(options: AskOptions): Promise<unknown> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    console.error(`${options.tag} OPENAI_API_KEY 가 설정되지 않았습니다 (Vercel 환경 변수 확인).`);
    return null;
  }
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs),
      body: JSON.stringify({
        model: options.model,
        ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
        messages: options.messages,
        response_format: {
          type: "json_schema",
          json_schema: { name: options.schemaName, strict: true, schema: options.schema },
        },
      }),
    });
    if (!res.ok) {
      // 원인을 알 수 있게 OpenAI 오류 종류(코드)만 남긴다 (예: model_not_found, insufficient_quota)
      const err = (await res.json().catch(() => null)) as { error?: { code?: string; type?: string } } | null;
      console.error(`${options.tag} AI 응답 오류:`, res.status, err?.error?.code ?? err?.error?.type ?? "");
      return null;
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return JSON.parse(data.choices?.[0]?.message?.content ?? "null");
  } catch (error) {
    console.error(`${options.tag} AI 호출 실패:`, error instanceof Error ? error.name : "unknown");
    return null;
  }
}
