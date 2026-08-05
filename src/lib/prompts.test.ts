import test from "node:test";
import assert from "node:assert/strict";
import { sessionPrompt, overviewPrompt, projectPrompt, archiveSkillPrompt, saveStatePrompt } from "./prompts.ts";

const base = {
  origin: "http://127.0.0.1:3000",
  sessionId: "abc_123",
  title: "Fix the login bug",
  cwd: "/work/app",
  models: ["anthropic/claude-sonnet-4", "openrouter/deepseek-v4-flash"],
  createdAt: "2025-01-01T10:00:00Z",
};

test("sessionPrompt: every variant points the agent at the local API", () => {
  for (const v of ["explain", "intent", "resume", "postmortem", "skill"] as const) {
    const p = sessionPrompt(base, v);
    assert.match(p, /http:\/\/127\.0\.0\.1:3000\/api\/sessions\/abc_123/);
    assert.match(p, /read-only/);
    assert.match(p, /Fix the login bug/);
    assert.match(p, /\/work\/app/);
    assert.match(p, /deepseek-v4-flash/);
    assert.match(p, /do not ask me to paste/);
  }
});

test("sessionPrompt: intent variant asks for intent and outcome", () => {
  const p = sessionPrompt(base, "intent");
  assert.match(p, /Determine the user's intent/);
  assert.match(p, /INTENT — what was the user trying to accomplish/);
  assert.match(p, /OUTCOME — was the intent fulfilled/);
});

test("sessionPrompt: variants differ from each other", () => {
  const a = sessionPrompt(base, "intent");
  const b = sessionPrompt(base, "explain");
  const c = sessionPrompt(base, "resume");
  assert.notEqual(a, b);
  assert.notEqual(b, c);
  assert.match(b, /never used an AI assistant/);
  assert.match(c, /handoff brief/);
});

test("sessionPrompt: handles empty models list", () => {
  const p = sessionPrompt({ ...base, models: [] }, "intent");
  assert.match(p, /none recorded/);
});

test("sessionPrompt: parent session id is embedded when present, absent otherwise", () => {
  const p = sessionPrompt({ ...base, parentSessionId: "parent_enc" }, "intent");
  assert.match(p, /parent session/i);
  assert.match(p, /\/api\/sessions\/parent_enc/);
  const q = sessionPrompt(base, "intent");
  assert.ok(!q.includes("parent session"), "no parent mention without a parent");
});

test("sessionPrompt: postmortem variant asks for verdict, causes, and refusals", () => {
  const p = sessionPrompt(base, "postmortem");
  assert.match(p, /VERDICT/);
  assert.match(p, /WENT WELL/);
  assert.match(p, /WENT WRONG/);
  assert.match(p, /CAUSES/);
  assert.match(p, /REFUSALS/);
  assert.match(p, /COMPETING EXPLANATIONS/);
  assert.match(p, /NEXT SESSION/);
  assert.match(p, /Cite evidence for every claim/);
  assert.match(p, /would have done better — do not guess/);
  assert.notEqual(p, sessionPrompt(base, "intent"));
});

test("sessionPrompt: skill variant emits a valid SKILL.md draft", () => {
  const p = sessionPrompt(base, "skill");
  assert.match(p, /SKILL\.md/);
  assert.match(p, /fenced markdown code block/);
  assert.match(p, /~\/\.pi\/agent\/skills\//);
  assert.match(p, /lowercase a-z, 0-9, hyphens only/);
  assert.match(p, /Use when\.\.\./);
  assert.match(p, /DELETE THIS SECTION BEFORE SAVING/);
  assert.match(p, /proven \/ suggested/);
  assert.match(p, /NON-APPLICABILITY/);
  assert.match(p, /at most 8 rules and safeguards/);
  assert.notEqual(p, sessionPrompt(base, "postmortem"));
});

test("sessionPrompt: new variants exist and are distinct", () => {
  const security = sessionPrompt(base, "security");
  const notes = sessionPrompt(base, "notes");
  assert.match(security, /security auditor/);
  assert.match(security, /EXPOSURES/);
  assert.match(notes, /release notes for the work done/);
  assert.match(notes, /HEADLINE/);
  assert.notEqual(security, notes);
});

test("sessionPrompt: shared rules cover scale summary and prompt-less sessions", () => {
  const p = sessionPrompt(base, "intent");
  assert.match(p, /one line summarizing the transcript at a glance/);
  assert.match(p, /no user prompt/);
  assert.match(p, /never from recency/);
});

test("saveStatePrompt: freezes the transcript at an entry for the duel and resume modes", () => {
  const input = { ...base, entryId: "ab cd" };
  const p = saveStatePrompt(input, "next");
  assert.match(p, /until=ab%20cd/);
  assert.match(p, /read-only/);
  assert.match(p, /FROZEN PRESENT/);
  assert.match(p, /PROPOSE/);
  assert.match(p, /COMPARE/);
  assert.match(p, /VERDICT/);
  const c = saveStatePrompt(input, "continue");
  assert.match(c, /until=ab%20cd/);
  assert.match(c, /CURRENT STATE/);
  assert.match(c, /FIRST ACTION/);
  assert.notEqual(p, c);
});

test("overviewPrompt: points at the archive endpoint, read-only, grounded", () => {
  const p = overviewPrompt("http://127.0.0.1:3000");
  assert.match(p, /http:\/\/127\.0\.0\.1:3000\/api\/sessions\b/);
  assert.match(p, /strictly read-only/);
  assert.match(p, /Ground every claim in the data/);
  assert.match(p, /failureSignatures/);
  assert.match(p, /PATTERNS/);
  assert.match(p, /failedCalls/);
});

test("projectPrompt: scopes an agent to one project directory", () => {
  const p = projectPrompt("http://127.0.0.1:3000", "/work/app");
  assert.match(p, /is exactly:/);
  assert.match(p, /\/work\/app/);
  assert.match(p, /\/api\/sessions\b/);
  assert.match(p, /this project's sessions/);
  assert.match(p, /Ground every claim in the data/);
  assert.match(p, /signatures field/);
  assert.match(p, /PATTERNS/);
});

test("archiveSkillPrompt: distills a cross-session SKILL.md from the archive", () => {
  const p = archiveSkillPrompt("http://127.0.0.1:3000");
  assert.match(p, /\/api\/sessions\b/);
  assert.match(p, /fenced markdown code block/);
  assert.match(p, /at least two independent sessions/);
  assert.match(p, /recoveryTools/);
  assert.match(p, /topRecoveryTools/);
  assert.match(p, /DELETE THIS SECTION BEFORE SAVING/);
  assert.match(p, /strong: 3\+ sessions/);
  assert.match(p, /at most 10 rules and safeguards/);
  assert.match(p, /~\/\.pi\/agent\/skills\//);
  assert.notEqual(p, overviewPrompt("http://127.0.0.1:3000"));
});
