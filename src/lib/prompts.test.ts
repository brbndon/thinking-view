import test from "node:test";
import assert from "node:assert/strict";
import {
  sessionPrompt,
  overviewPrompt,
  projectPrompt,
  archiveSkillPrompt,
  promptReviewPrompt,
  distillSynthesisPrompt,
  duelAdjudicationPrompt,
  saveStatePrompt,
} from "./prompts.ts";

const base = {
  origin: "http://127.0.0.1:3000",
  sessionId: "abc_123",
  title: "Fix the login bug",
  cwd: "/work/app",
  models: ["anthropic/claude-sonnet-4", "openrouter/deepseek-v4-flash"],
  createdAt: "2025-01-01T10:00:00Z",
};

test("sessionPrompt: every variant points the agent at the local API and the digest", () => {
  for (const v of ["explain", "intent", "resume", "postmortem", "skill", "wins", "review", "duel", "security", "notes", "harvest"] as const) {
    const p = sessionPrompt(base, v);
    assert.match(p, /http:\/\/127\.0\.0\.1:3000\/api\/sessions\/abc_123/);
    assert.match(p, /http:\/\/127\.0\.0\.1:3000\/api\/distill\/abc_123/);
    assert.match(p, /read-only/);
    assert.match(p, /Fix the login bug/);
    assert.match(p, /\/work\/app/);
    assert.match(p, /deepseek-v4-flash/);
    assert.match(p, /do not ask me to paste/);
  }
});

test("sessionPrompt: intent variant compares request to delivered output", () => {
  const p = sessionPrompt(base, "intent");
  assert.match(p, /Compare the user's request to what the model actually delivered/);
  assert.match(p, /REQUEST — quote each distinct user ask/);
  assert.match(p, /DELIVERED — extract the model's output/);
  assert.match(p, /FIT — for each request/);
  assert.match(p, /QUALITY — was the delivered work good/);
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

test("sessionPrompt: postmortem variant asks for request, delivered, verdict, causes, and refusals", () => {
  const p = sessionPrompt(base, "postmortem");
  assert.match(p, /REQUEST — what the user asked for/);
  assert.match(p, /DELIVERED — what the model actually produced/);
  assert.match(p, /VERDICT/);
  assert.match(p, /WENT WELL/);
  assert.match(p, /WENT WRONG/);
  assert.match(p, /CAUSES/);
  assert.match(p, /REFUSALS/);
  assert.match(p, /alternate reading/);
  assert.match(p, /NEXT SESSION/);
  assert.match(p, /Cite evidence for every claim/);
  assert.match(p, /matched the ask/);
  // Inventory before judgment: REQUEST → DELIVERED → VERDICT
  const req = p.indexOf("1. REQUEST");
  const del = p.indexOf("2. DELIVERED");
  const ver = p.indexOf("3. VERDICT");
  assert.ok(req < del && del < ver, "postmortem orders request → delivered → verdict");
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

test("sessionPrompt: win distillation extracts delivery, scores fit, then distills moves", () => {
  const p = sessionPrompt(base, "wins");
  assert.match(p, /extract what the model DELIVERED/);
  assert.match(p, /USER'S REQUEST/);
  assert.match(p, /REQUEST — quote each distinct user ask/);
  assert.match(p, /DELIVERED — what left the session as real output/);
  assert.match(p, /FIT — for the final request/);
  assert.match(p, /complete \| partial \| missed \| wrong \| over-scoped/);
  assert.match(p, /hadAnswer/);
  assert.match(p, /closedWithAnswer/);
  assert.match(p, /tool-only delivery/);
  assert.match(p, /over-scoped delivery/);
  assert.match(p, /nothing worth distilling/);
  assert.match(p, /VERDICT/);
  assert.match(p, /MOVES/);
  assert.match(p, /THE MOVE/);
  assert.match(p, /EVIDENCE/);
  assert.match(p, /WHY IT WORKED/);
  assert.match(p, /WHEN TO REUSE/);
  assert.match(p, /COSTS/);
  assert.match(p, /KEEP/);
  assert.match(p, /At most six/);
  assert.match(p, /Never invent a delivery/);
  assert.notEqual(p, sessionPrompt(base, "postmortem"));
});

test("sessionPrompt: harvest scores fit then emits a skill or stops, and POSTs the report", () => {
  const p = sessionPrompt(base, "harvest");
  assert.match(p, /http:\/\/127\.0\.0\.1:3000\/api\/distill\/abc_123/);
  assert.match(p, /Fetch the digest first/);
  assert.match(p, /REQUEST — quote each distinct user ask/);
  assert.match(p, /DELIVERED — what left the session as real output/);
  assert.match(p, /FIT — for the final request/);
  assert.match(p, /complete \| partial \| missed \| wrong \| over-scoped/);
  assert.match(p, /VERDICT/);
  assert.match(p, /MOVES/);
  assert.match(p, /COSTS/);
  assert.match(p, /KEEP/);
  assert.match(p, /nothing worth distilling/);
  assert.match(p, /do not emit a skill/);
  assert.match(p, /SKILL\.md/);
  assert.match(p, /TRIGGER/);
  assert.match(p, /NON-APPLICABILITY/);
  assert.match(p, /DELETE THIS SECTION BEFORE SAVING/);
  assert.match(p, /at most 8 rules/);
  assert.match(p, /POST http:\/\/127\.0\.0\.1:3000\/api\/distills/);
  assert.match(p, /POST \/api\/distills is the allowed write/);
  assert.match(p, /"variant": "Harvest"/);
  assert.match(p, /"sessionId": "abc_123"/);
  assert.match(p, /If the POST fails, print the full report/);
  assert.notEqual(p, sessionPrompt(base, "wins"));
  assert.notEqual(p, sessionPrompt(base, "skill"));
});

test("sessionPrompt: prompt review scores the user's prompts against the thinking", () => {
  const p = sessionPrompt(base, "review");
  assert.match(p, /USER's prompts/);
  assert.match(p, /fenced block/);
  assert.match(p, /INTENT/);
  assert.match(p, /CLARITY/);
  assert.match(p, /GUESSES/);
  assert.match(p, /REWORK/);
  assert.match(p, /REWRITE/);
  assert.match(p, /PATTERNS/);
  assert.match(p, /TOP 3/);
  assert.match(p, /had to guess or assume/);
  assert.match(p, /Never invent better outcomes/);
  assert.notEqual(p, sessionPrompt(base, "wins"));
});

test("sessionPrompt: duel verdict asks for a compact comparable verdict", () => {
  const p = sessionPrompt(base, "duel");
  assert.match(p, /under 250 words/);
  assert.match(p, /REQUEST — the user's ask/);
  assert.match(p, /DELIVERED — what the model actually shipped/);
  assert.match(p, /VERDICT/);
  assert.match(p, /SIGNALS/);
  assert.match(p, /DOUBTS/);
  assert.match(p, /checked against the session/);
  assert.match(p, /hadAnswer/);
  assert.match(p, /closedWithAnswer/);
  assert.match(p, /answer text only/);
  assert.match(p, /over-scoped/);
  assert.match(p, /edited-then-verified/);
  assert.notEqual(p, sessionPrompt(base, "wins"));
});

test("duelAdjudicationPrompt: embeds both verdicts and points at the digest", () => {
  const p = duelAdjudicationPrompt({
    origin: "http://127.0.0.1:3000",
    sessionId: "abc_123",
    verdictA: "VERDICT — good\nDELIVERED — e2",
    verdictB: "VERDICT — mixed\nDELIVERED — e4",
  });
  assert.match(p, /http:\/\/127\.0\.0\.1:3000\/api\/distill\/abc_123/);
  assert.match(p, /Reviewer A's verdict/);
  assert.match(p, /Reviewer B's verdict/);
  assert.match(p, /VERDICT — good/);
  assert.match(p, /VERDICT — mixed/);
  assert.match(p, /DISAGREEMENTS/);
  assert.match(p, /EVIDENCE/);
  assert.match(p, /MERGED VERDICT/);
  assert.match(p, /request-fit/);
  assert.match(p, /delivered vs what was asked/);
  assert.match(p, /UNRESOLVED/);
  assert.match(p, /strictly read-only/);
});

test("duelAdjudicationPrompt: a verdict containing a code fence cannot break the document", () => {
  const p = duelAdjudicationPrompt({
    origin: "o",
    sessionId: "s",
    verdictA: "```",
    verdictB: "x",
  });
  assert.ok(!p.includes("``````"), "fence grows so content cannot close it");
  assert.ok(p.indexOf("````") > -1, "four-backtick fence used");
});

test("distillSynthesisPrompt: synthesizes the corpus into playbooks", () => {
  const p = distillSynthesisPrompt("http://127.0.0.1:3000");
  assert.match(p, /http:\/\/127\.0\.0\.1:3000\/api\/distills\b/);
  assert.match(p, /\/api\/distills\/<id>/);
  assert.match(p, /\/api\/sessions\b/);
  assert.match(p, /CORPUS/);
  assert.match(p, /PER PROJECT/);
  assert.match(p, /AGREEMENT/);
  assert.match(p, /SKILLS/);
  assert.match(p, /GAPS/);
  assert.match(p, /which you will not do/);
  assert.match(p, /too small to conclude/);
  assert.notEqual(p, overviewPrompt("http://127.0.0.1:3000"));
});

test("promptReviewPrompt: samples the archive and reviews prompt style", () => {
  const p = promptReviewPrompt("http://127.0.0.1:3000");
  assert.match(p, /http:\/\/127\.0\.0\.1:3000\/api\/sessions\b/);
  assert.match(p, /\/api\/distill\/<id>/);
  assert.match(p, /at most eight sessions/);
  assert.match(p, /two of the most recent/);
  assert.match(p, /SAMPLE/);
  assert.match(p, /PER PROJECT/);
  assert.match(p, /PATTERNS/);
  assert.match(p, /TOP 3/);
  assert.match(p, /GUESSING/);
  assert.match(p, /read-only/);
  assert.notEqual(p, overviewPrompt("http://127.0.0.1:3000"));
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
