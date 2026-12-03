// 테스트청사(99번)와 그 접속 코드를 만든다 (2026-12-03 사용자 요청: 실제 휴대폰·PC 에서 시험용).
//
// 실행:   node --env-file=.env scripts/add-test-office.mjs
// 코드 새로 받기: node --env-file=.env scripts/add-test-office.mjs --force  (옛 코드로 입장한 상태는 풀린다)
//
// - offices 표에 (99, 테스트청사)를 넣는다. 13곳 목록(lib/offices.ts 의 OFFICES)에는 없어서 현황판·엑셀에는 나오지 않는다.
// - 코드는 seed-codes.mjs 와 같은 방식(숫자 6자리, 해시만 DB 저장)으로 만들고, 원문은 .env.codes.local 에만 적는다.
//   화면(터미널)에는 코드를 출력하지 않는다.

import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { generateCode, hashCode } from "../lib/access-code.ts";

const TEST_ID = 99;
const TEST_NAME = "테스트청사";
const OUTPUT_FILE = ".env.codes.local";
const force = process.argv.includes("--force");

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key || !process.env.CODE_PEPPER) {
  console.error(".env 에 SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CODE_PEPPER 가 모두 있어야 합니다.");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

const office = await db.from("offices").upsert({ id: TEST_ID, name: TEST_NAME }, { onConflict: "id" });
if (office.error) {
  console.error("테스트청사 저장 실패:", office.error.code, office.error.message);
  process.exit(1);
}

const { data: existing, error: readError } = await db
  .from("access_codes")
  .select("id, version")
  .eq("role", "office")
  .eq("office_id", TEST_ID)
  .maybeSingle();
if (readError) {
  console.error("기존 코드를 읽지 못했습니다:", readError.code);
  process.exit(1);
}
if (existing && !force) {
  console.log(`테스트청사 접속 코드가 이미 있습니다. ${OUTPUT_FILE} 에서 확인하세요. (새로 받으려면 --force)`);
  process.exit(0);
}

// 다른 청사 코드와 겹치면(unique 위반) 다시 뽑는다
let code;
for (let tries = 0; tries < 5; tries++) {
  code = generateCode();
  const hash = hashCode(code);
  const result = existing
    ? await db.from("access_codes").update({ code_hash: hash, version: existing.version + 1 }).eq("id", existing.id)
    : await db.from("access_codes").insert({ role: "office", office_id: TEST_ID, code_hash: hash, version: 1 });
  if (!result.error) break;
  if (result.error.code !== "23505") {
    console.error("코드 저장 실패:", result.error.code);
    process.exit(1);
  }
  code = undefined;
}
if (!code) {
  console.error("코드를 만들지 못했습니다. 다시 실행해 주세요.");
  process.exit(1);
}

// .env.codes.local 의 테스트청사 줄을 새 코드로 바꾸거나 덧붙인다
const label = `${TEST_ID}번 ${TEST_NAME}`;
let text = "";
try {
  text = readFileSync(OUTPUT_FILE, "utf8");
} catch {
  // 파일이 없으면 새로 만든다
}
const lines = text.split(/\r?\n/).filter((l) => l !== "" && !l.startsWith(`${label}=`));
lines.push(`${label}=${code}`);
writeFileSync(OUTPUT_FILE, `${lines.join("\n")}\n`);
console.log(`테스트청사(${TEST_ID}번)와 접속 코드를 만들었습니다. 코드는 ${OUTPUT_FILE} 의 "${label}" 줄에 있습니다.`);
