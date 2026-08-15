/**
 * Copyable prompts that hand a session (or the whole archive) to another
 * agent. The prompts point the agent at this site's local read-only JSON
 * API, so a multi-megabyte transcript never needs to be pasted into a chat
 * — the agent fetches it itself with one curl.
 *
 * Pure string builders, client-safe (no Node builtins).
 */

export type SessionPromptVariant =
  | "explain"
  | "intent"
  | "resume"
  | "security"
  | "notes"
  | "postmortem"
  | "skill"
  | "wins"
  | "review"
  | "duel"
  | "harvest";

export const HARVEST_VARIANT = "Harvest";

export interface SessionPromptInput {
  /** e.g. "http://127.0.0.1:3000" — use window.location.origin at runtime */
  origin: string;
  /** url-safe session id as used in the site's routes (base64url of the path) */
  sessionId: string;
  title: string;
  cwd: string;
  models: string[];
  createdAt: string; // ISO
  /** url-safe id of the parent session, when this session was forked */
  parentSessionId?: string;
}

/** Single source of truth for copy-prompt menu labels + bodies. */
export const SESSION_PROMPT_VARIANTS: Record<
  SessionPromptVariant,
  { label: string; desc: string; body: string }
> = {
  intent: {
    label: "Determine intent",
    desc: "user request vs what the model delivered",
    body: [
      "Compare the user's request to what the model actually delivered. Answer in five parts:",
      "1. REQUEST — quote each distinct user ask (fenced), then restate the intent in one line. If the ask shifted mid-session, list the final intent and the earlier ones it superseded.",
      "2. DELIVERED — extract the model's output, not its plans: final answers (entry ids + short quote or paraphrase), files created/edited, commands that changed state, artifacts produced. Skip pure reasoning that never left the session as action or answer.",
      "3. FIT — for each request (or the final intent if one dominated): complete, partial, missed, wrong, or over-scoped. Name what still missing, uncertain, or blocked, with entry ids.",
      "4. QUALITY — was the delivered work good for that request? One or two sentences grounded in verification moves, failed calls, and whether the answer matches the ask (not just that something shipped).",
      "5. NEXT STEP — the single most useful thing to do next.",
      "If the intent is ambiguous, list the plausible readings and the evidence for each. Never invent a delivery the transcript does not show.",
    ].join("\n"),
  },
  postmortem: {
    label: "Post-mortem",
    desc: "why the assistant did well or poorly, evidence-cited",
    body: [
      "Review this session as a performance post-mortem of the assistant. Answer in eight parts:",
      "1. REQUEST — what the user asked for (one or two sentences; quote the key phrasing).",
      "2. DELIVERED — what the model actually produced (answers, edits, artifacts), with entry ids. Separate shipped output from plans that stayed in the thinking.",
      "3. VERDICT — the assistant's overall performance against that request: good, mixed, or poor, in one or two sentences. Lead with whether the delivered output matched the ask, then process quality.",
      "4. WENT WELL — what worked and WHY: the reasoning move, decision, or tool call that carried the session, with the evidence.",
      "5. WENT WRONG — what failed and WHY: for each failure, name the earliest moment it became foreseeable and cite the entry where it began. Include partial or wrong delivery even when tools succeeded.",
      "6. CAUSES — separate the assistant's contribution from everything else: prompt quality, task difficulty, missing or stale context, tool or environment failures, model limits. Label each cause proven, suggested, or speculative.",
      "7. REFUSALS — conclusions the transcript cannot support, plus weak spots: where evidence is ambiguous, name the alternate reading and the single observation that would disambiguate it. State what evidence would be needed for any guess (for example, whether a different model, prompt, or skill would have done better — do not invent it).",
      "8. NEXT SESSION — the two or three concrete changes most likely to improve the next session (prompt phrasing, model choice, a skill, a workflow change), each tied to a cited success or failure above.",
      "Cite evidence for every claim: entry ids, quoted reasoning excerpts, tool call ids. Never smooth over a failure or inflate a success to make the session look better or worse than it was.",
    ].join("\n"),
  },
  skill: {
    label: "Skill draft",
    desc: "a reusable SKILL.md distilled from this session",
    body: [
      "Distill this session into a ready-to-save pi skill (SKILL.md) that encodes what worked and what failed, so the next session starts smarter.",
      "Output ONE fenced markdown code block containing the complete SKILL.md, preceded by one line naming the skill and its save path (~/.pi/agent/skills/<name>/SKILL.md).",
      "",
      "Extraction rules:",
      "- Only patterns that repeat in this session or are clearly generalizable. Repeated wins become rules; repeated mistakes and recovery moves become safeguards. Exclude speculative one-off observations.",
      "- Every rule and safeguard states: TRIGGER (when it applies), ACTION (what to do), and NON-APPLICABILITY (when it does not apply).",
      "- Phrase rules positively — state the target behavior; keep a prohibition only for a hard guardrail.",
      "- Never invent capabilities the session did not use.",
      "",
      "Frontmatter (must validate):",
      "- name: lowercase a-z, 0-9, hyphens only; 1-64 chars; no leading, trailing, or consecutive hyphens; derived from the project or the dominant pattern.",
      "- description: max 1024 chars; front-load one leading word and include explicit trigger phrasing (\"Use when...\") so the skill fires reliably.",
      "",
      "Structure:",
      "- One short section naming the leading word and what the skill governs (1-3 sentences).",
      "- RULES — the repeated wins, as steps with checkable completion criteria or flat reference.",
      "- SAFEGUARDS — guardrails from this session's failures.",
      "- PROVENANCE — a section at the end, prefixed with \"DELETE THIS SECTION BEFORE SAVING:\", listing each rule's evidence: entry ids, quoted reasoning or tool excerpts, and a confidence label (proven / suggested). The skill body itself stays citation-free.",
      // Session-scoped draft: tight cap — one session rarely supports more.
      "- Keep the file lean: no filler, no generic advice the agent would follow anyway, at most 8 rules and safeguards combined.",
    ].join("\n"),
  },
  wins: {
    label: "Win distillation",
    desc: "extract model output, score it against the request, distill the wins",
    body: [
      "Primary job: extract what the model DELIVERED and judge it against the USER'S REQUEST. Only then distill the reasoning moves worth repeating.",
      "Fetch the digest first (step 2 above) — it pairs each user prompt with the thinking, the answer, tool outcomes, and deterministic per-turn flags (including hadAnswer / closedWithAnswer). Fetch the full transcript only to follow up on a truncated field or an abandoned branch.",
      "1. REQUEST — quote each distinct user ask (fenced blocks). Restate the target outcome in one line. If the user changed direction, mark which ask is the final target.",
      "2. DELIVERED — what left the session as real output, not plans still in the thinking:",
      "   - final answers (entry ids + short exact quotes)",
      "   - files created/edited and material tool effects (entry ids + paths or command outcomes)",
      "   - artifacts or handoffs the user could use without re-running the session",
      "   Prefer assistantMessages.answer and successful tool results over thinking. hadAnswer / closedWithAnswer are answer-text flags only — tool-only delivery can still be complete when successful tools/edits match the ask; say so when those flags are false but tools shipped the work.",
      "3. FIT — for the final request (and earlier asks if they still matter): complete | partial | missed | wrong | over-scoped. One short paragraph: which parts of the request the delivery satisfies, which it does not, and the evidence. Process signals (first-try success, recoveries, redos, failed calls, verificationMoves, editedThenVerified) support the judgment; they do not replace it.",
      "4. VERDICT — good, mixed, or poor in one or two sentences. Matching delivery can be good even with messy process; a clean process that missed the ask is poor or mixed; over-scoped delivery (extra work beyond the ask) is mixed unless the user clearly welcomed the expansion. If FIT is missed/wrong (or the session is poor with nothing reusable), explain in one paragraph why there is nothing worth distilling, then STOP.",
      "5. MOVES — only when the session earned a good or mixed verdict. At most six reasoning moves that caused the good delivery (or the strongest partial wins). Each as a short block:",
      "   - THE MOVE — what the model decided or did: a question it asked itself, information it gathered before acting, an alternative it considered and rejected and why, a mid-course correction, a verification step, a choice that made the output match the request.",
      "   - EVIDENCE — entry ids plus a short exact quote from the reasoning, the tool call, the tool output, or the final answer.",
      "   - WHY IT WORKED — the mechanism, in one sentence (tie it to FIT when possible).",
      "   - WHEN TO REUSE — the observable condition that should trigger the same move next time.",
      "6. COSTS — redos, failed calls, dead ends, tokens, time, or over-scoping. Name the single cheapest improvement for the next similar request.",
      "7. KEEP — one line each: which moves are general enough to become a skill or a prompt habit, and which were one-offs.",
      "Ground every claim in the digest/transcript; cite entry ids; quote outputs and reasoning exactly. Never invent a delivery; never smooth over a miss or inflate a win.",
    ].join("\n"),
  },
  review: {
    label: "Prompt review",
    desc: "score and rewrite the user's prompts against the thinking",
    body: [
      "Review the USER's prompts in this session — the quality of the requests, not the assistant's work. The digest lists every user prompt in turn order with the thinking each one produced.",
      "Fetch the digest first (step 2 above). Fetch the full transcript only when a prompt or a quoted thinking passage is truncated there.",
      "For each user prompt (quote it exactly, in a fenced block):",
      "1. INTENT — what the user wanted, restated in one line.",
      "2. CLARITY — score 1–5 with a one-line reason (ambiguity, missing context, scope, contradictions).",
      "3. GUESSES — what the assistant's thinking had to guess or assume about the request. Quote the reasoning that shows the guess. If nothing had to be guessed, say so.",
      "4. REWORK — evidence the prompt cost rework: the assistant asked for clarification, took a wrong direction, or re-did work traceable to the request (cite entry ids).",
      "5. REWRITE — a concrete rewritten prompt that removes the guesswork and keeps the user's intent, in a fenced block.",
      "Then:",
      "PATTERNS — the user's prompt-writing style across the session: what made the good turns good and the bad turns bad, ranked by impact.",
      "TOP 3 — the three changes to prompt style with the biggest expected impact, each tied to a cited turn above.",
      "Be respectful and specific: praise what worked, and only criticize what the transcript proves cost something. Never invent better outcomes for hypothetical prompts.",
    ].join("\n"),
  },
  duel: {
    label: "Duel verdict",
    desc: "a compact verdict for comparing two reviewers on this session",
    body: [
      "Produce a COMPACT verdict for comparing reviewers against each other. Keep it under 250 words, five labeled parts, no prose sections:",
      "1. REQUEST — the user's ask in one line.",
      "2. DELIVERED — what the model actually shipped (answer / edits / artifacts), one line with entry ids.",
      "3. VERDICT — good, mixed, or poor against that request, in one line (fit first, then process; over-scoped → mixed unless the user welcomed it).",
      "4. SIGNALS — the 2–4 deterministic digest flags that matter most (hadAnswer, closedWithAnswer, first-try success, recoveries, redos, verification moves, edited-then-verified, failed calls), one line. hadAnswer / closedWithAnswer cover answer text only — not tool-mediated delivery.",
      "5. DOUBTS — what you could not determine, in one or two lines.",
      "Quote entry ids exactly — they are checked against the session afterwards.",
    ].join("\n"),
  },
  explain: {
    label: "Explain like I'm new",
    desc: "plain-language recap for someone unfamiliar with AI assistants",
    body: [
      "Explain this session to a person who has never used an AI assistant. Use everyday language:",
      "- Who was involved (the person and the AI) and what the person wanted.",
      "- Step by step: what the assistant did, including what it was privately thinking at each step (quote short excerpts).",
      "- What went well, what went wrong, and the final outcome.",
      "- Define every technical term the first time you use it (model, token, reasoning, compaction, branch, tool call...).",
    ].join("\n"),
  },
  resume: {
    label: "Resume this work",
    desc: "state, remaining steps, risks — a handoff brief",
    body: [
      "Produce a handoff brief for continuing this work:",
      "1. CURRENT STATE — what exists now (files changed, commands run, artifacts produced).",
      "2. COMPLETED — what is finished and verified.",
      "3. OUTSTANDING — remaining work, in priority order.",
      "4. FIRST ACTION — the concrete next step, including the exact command if one is needed.",
      "5. RISKS — errors, failed commands, questionable decisions, or security concerns visible in the transcript.",
    ].join("\n"),
  },
  security: {
    label: "Security review",
    desc: "exposures, risky actions, vulnerabilities",
    body: [
      "Review this session as a security auditor. Answer in four parts:",
      "1. EXPOSURES — secrets, credentials, tokens, or private data visible in the transcript (prompts, reasoning, tool calls, outputs). Name where each appeared.",
      "2. RISKY ACTIONS — commands or file operations that were destructive, irreversible, or surprising: deletes, overwrites, network calls, installs, permission changes.",
      "3. WEAKNESSES — code, configuration, or commands produced in this session with security problems: injection risks, unsafe defaults, missing validation, exposed ports.",
      "4. VERDICT — the single most important thing to fix first, and anything the user should stop doing immediately.",
      "Be concrete: quote the exact command, path, or line each finding refers to.",
    ].join("\n"),
  },
  notes: {
    label: "Release notes",
    desc: "a changelog-style summary ready to share",
    body: [
      "Write release notes for the work done in this session, as if shipping to users:",
      "1. HEADLINE — one plain sentence on what this change delivers.",
      "2. FEATURES — user-visible additions, in plain language.",
      "3. FIXES — what was repaired or improved, briefly.",
      "4. NOTES — anything users need to know: breaking changes, new setup steps, known limitations.",
      "Keep it short, concrete, and jargon-free — someone skimming a changelog should get it.",
    ].join("\n"),
  },
  harvest: {
    label: HARVEST_VARIANT,
    desc: "verdict against the request, then a skill if it earned one",
    body: [
      "Primary job: extract what the model DELIVERED and judge it against the USER'S REQUEST. Only then distill a reusable skill, and only if the session earned it.",
      "Fetch the digest first (step 2 above) — it pairs each user prompt with the thinking, the answer, tool outcomes, and deterministic per-turn flags (including hadAnswer / closedWithAnswer). Fetch the full transcript only to follow up on a truncated field or an abandoned branch.",
      "1. REQUEST — quote each distinct user ask (fenced blocks). Restate the target outcome in one line. If the user changed direction, mark which ask is the final target.",
      "2. DELIVERED — what left the session as real output, not plans still in the thinking:",
      "   - final answers (entry ids + short exact quotes)",
      "   - files created/edited and material tool effects (entry ids + paths or command outcomes)",
      "   - artifacts or handoffs the user could use without re-running the session",
      "   Prefer assistantMessages.answer and successful tool results over thinking. hadAnswer / closedWithAnswer are answer-text flags only — tool-only delivery can still be complete when successful tools/edits match the ask; say so when those flags are false but tools shipped the work.",
      "3. FIT — for the final request (and earlier asks if they still matter): complete | partial | missed | wrong | over-scoped. One short paragraph: which parts of the request the delivery satisfies, which it does not, and the evidence. Process signals (first-try success, recoveries, redos, failed calls, verificationMoves, editedThenVerified) support the judgment; they do not replace it.",
      "4. VERDICT — good, mixed, or poor in one or two sentences. Matching delivery can be good even with messy process; a clean process that missed the ask is poor or mixed; over-scoped delivery (extra work beyond the ask) is mixed unless the user clearly welcomed the expansion. If FIT is missed/wrong (or the session is poor with nothing reusable), explain in one paragraph why there is nothing worth distilling, do not emit a skill, then skip to SAVE.",
      "5. MOVES — only when the session earned a good or mixed verdict. At most six reasoning moves that caused the good delivery (or the strongest partial wins). Each as a short block:",
      "   - THE MOVE — what the model decided or did.",
      "   - EVIDENCE — entry ids plus a short exact quote.",
      "   - WHY IT WORKED — the mechanism, in one sentence.",
      "   - WHEN TO REUSE — the observable condition that should trigger the same move next time.",
      "6. COSTS — redos, failed calls, dead ends, tokens, time, or over-scoping. Name the single cheapest improvement for the next similar request.",
      "7. KEEP — one line each: which moves are general enough to become a skill or a prompt habit, and which were one-offs.",
      "8. SKILL — only when VERDICT is good or mixed. Output ONE fenced markdown code block containing a complete SKILL.md, preceded by one line naming the skill and its save path (~/.pi/agent/skills/<name>/SKILL.md).",
      "   Extraction rules: only patterns that repeat in this session or are clearly generalizable. Repeated wins become rules; repeated mistakes and recovery moves become safeguards. Exclude speculative one-off observations.",
      "   Every rule and safeguard states: TRIGGER (when it applies), ACTION (what to do), and NON-APPLICABILITY (when it does not apply).",
      "   Phrase rules positively — state the target behavior; keep a prohibition only for a hard guardrail.",
      "   Never invent capabilities the session did not use.",
      "   Frontmatter (must validate): name lowercase a-z, 0-9, hyphens only; 1-64 chars; no leading, trailing, or consecutive hyphens. description max 1024 chars; front-load one leading word and include explicit trigger phrasing (\"Use when...\").",
      "   Structure: one short section naming the leading word; RULES; SAFEGUARDS; PROVENANCE at the end prefixed with \"DELETE THIS SECTION BEFORE SAVING:\", listing each rule's evidence (entry ids, quoted excerpts, proven/suggested). The skill body itself stays citation-free.",
      "   Keep the file lean: no filler, no generic advice the agent would follow anyway, at most 8 rules and safeguards combined.",
      "9. SAVE — after the report, POST it to the local corpus using the exact POST instructions at the end of this prompt. Do not ask the user to save it unless the POST fails.",
      "Ground every claim in the digest/transcript; cite entry ids; quote outputs and reasoning exactly. Never invent a delivery; never smooth over a miss or inflate a win.",
    ].join("\n"),
  },
};

const SHARED_RULES = [
  "Analyze the ENTIRE transcript, including every reasoning block (the assistant's private thinking), tool calls and their outputs, compaction summaries, and abandoned-branch markers.",
  "Ground every claim in the transcript and cite evidence (reasoning excerpts, tool outputs, entry ids).",
  "Separate what actually happened from what was merely planned in the reasoning.",
  "If the data is ambiguous or incomplete, say so explicitly. Never invent details.",
  "Be concise; prefer bullet points.",
  "Begin your answer with one line summarizing the transcript at a glance: entries, messages, tool calls, thinking blocks, compactions, branches, and total size.",
  "If the transcript has no user prompt (an agent-only or subagent run), say so plainly; reconstruct intent from parent-session context, tool results, and file paths — never from recency or assumption alone.",
].join("\n");

function preamble(input: SessionPromptInput): string {
  const modelList =
    input.models.length > 0
      ? `Models used: ${input.models.join(", ")}`
      : "Models used: (none recorded)";
  return [
    "You are analyzing a recorded session of pi, a local AI coding assistant that runs on this machine.",
    "",
    "Read the data yourself from a local read-only website (Thinking View) — do not ask me to paste a transcript:",
    `1. Fetch the full transcript: ${input.origin}/api/sessions/${input.sessionId}  (JSON, one request)`,
    `2. Optional — fetch the compact digest instead: ${input.origin}/api/distill/${input.sessionId}  (JSON: the main branch grouped into turns — each user prompt paired with the thinking, the answer, the tool calls and their outcomes, per-turn flags, failure signatures, divergences). Prefer it when the transcript is large; the digest flags every capped field.`,
    "3. If neither URL responds, tell me to start the Thinking View app and retry.",
    "4. The API is strictly read-only — you can inspect freely, but nothing on it can be changed.",
    "",
    `Session: ${input.title}`,
    `Working directory: ${input.cwd}`,
    modelList,
    `Started: ${input.createdAt}`,
    ...(input.parentSessionId
      ? [`Forked from a parent session — fetch it for context: ${input.origin}/api/sessions/${input.parentSessionId} (read it especially when the task in this session is unclear).`]
      : []),
  ].join("\n");
}

export function sessionPrompt(
  input: SessionPromptInput,
  variant: SessionPromptVariant,
): string {
  const parts = [
    preamble(input),
    "",
    SHARED_RULES,
    "",
    SESSION_PROMPT_VARIANTS[variant].body,
  ];
  if (variant === "harvest") {
    parts.push(
      "",
      "The transcript and digest API is read-only; POST /api/distills is the allowed write.",
      `POST ${input.origin}/api/distills`,
      "Content-Type: application/json",
      `Use sessionId ${input.sessionId} and variant "Harvest".`,
      `Example body: {"sessionId": "${input.sessionId}", "variant": "Harvest", "model": "<reviewer model if known>", "text": "<full report>"}`,
      "If the POST fails, print the full report so the user can paste it.",
    );
  }
  return parts.join("\n");
}

/** Archive-level prompt for the session browser page. */
export function overviewPrompt(origin: string): string {
  return [
    "You are analyzing the session archive of pi, a local AI coding assistant, served by a local read-only website (Thinking View).",
    "",
    `Read the index yourself: ${origin}/api/sessions  (JSON — one object with sessions, models, dirs, totals, and failureSignatures).`,
    "Every session object carries a signatures field: failedCalls, failedTools, errorOutputs, redoLoops, redoTools, recoveryTools, churnFiles, compactions, branchSummaries, offMainEntries.",
    "The failureSignatures aggregate sums these across the archive: sessionsWithFailures, failedCalls, errorOutputs, redoLoops, recoveries, compactions, offMainEntries, topFailedTools, topRedoTools, topRecoveryTools, topChurnFiles.",
    "The API is strictly read-only.",
    "",
    "Begin with one line summarizing the archive: sessions, total tokens, total cost, failed tool calls, and the most recent session.",
    "",
    "Analyze my recent sessions and report:",
    "1. WHAT — what have I been working on? Group by project directory, with session counts.",
    "2. FOCUS — what is my current, most recent work in progress?",
    "3. PATTERNS — recurring failure signatures: which tools fail most, where redo loops and file churn cluster, whether failures concentrate in specific models or directories. Name the strongest pattern and what it suggests for a reusable skill.",
    "4. STUCK — anything unfinished or suspicious: sessions that ended mid-task, failed commands, errors.",
    "5. COST — total tokens and estimated cost across the archive.",
    "6. PROMPTS — the three most useful prompt patterns in my history, quoted briefly.",
    "",
    "Ground every claim in the data and cite session titles or ids. If something is unclear, say so.",
  ].join("\n");
}

/** Per-project prompt for one group on the session browser page. */
export function projectPrompt(origin: string, dir: string): string {
  return [
    "You are analyzing the pi session archive of a local AI coding assistant, served by a local read-only website (Thinking View).",
    "",
    `Read the index yourself: ${origin}/api/sessions  (JSON — one object with sessions, models, dirs, totals, and failureSignatures).`,
    `Only consider sessions whose \`cwd\` is exactly: \`${dir}\``,
    "Each session object carries a signatures field (failedCalls, failedTools, errorOutputs, redoLoops, redoTools, recoveryTools, churnFiles, compactions, branchSummaries, offMainEntries).",
    "The API is strictly read-only.",
    "",
    "Begin with one line summarizing that project's sessions: count, total tokens, total cost, most recent.",
    "",
    "Report on this project's sessions:",
    "1. WHAT — what was built or changed in this project, grouped by topic.",
    "2. FOCUS — the most recent work in progress and its state.",
    "3. PATTERNS — recurring failure signatures in this project: failing tools, redo loops, file churn, and what they suggest for a reusable skill.",
    "4. STUCK — anything unfinished or suspicious: sessions that ended mid-task, failed commands, errors.",
    "5. COST — total tokens and estimated cost for this project.",
    "",
    "Ground every claim in the data and cite session titles or ids. If something is unclear, say so.",
  ].join("\n");
}

/** Archive-level skill draft: distills a SKILL.md from patterns that recur
 *  across the whole store, backed by the signature stats. */
export function archiveSkillPrompt(origin: string): string {
  return [
    "You are distilling a reusable pi skill (SKILL.md) from the session archive of pi, a local AI coding assistant, served by a local read-only website (Thinking View).",
    "",
    `Read the index yourself: ${origin}/api/sessions  (JSON — one object with sessions, models, dirs, totals, and failureSignatures).`,
    "Every session object carries a signatures field: failedCalls, failedTools, errorOutputs, redoLoops, redoTools, recoveryTools, churnFiles, compactions, branchSummaries, offMainEntries.",
    "The failureSignatures aggregate sums these across the archive: sessionsWithFailures, failedCalls, errorOutputs, redoLoops, recoveries, compactions, offMainEntries, topFailedTools, topRedoTools, topRecoveryTools, topChurnFiles.",
    `Fetch individual sessions (${origin}/api/sessions/<id>) only when you need detail the index does not carry.`,
    "The API is strictly read-only.",
    "",
    "Output ONE fenced markdown code block containing a complete SKILL.md, preceded by one line naming the skill and its save path (~/.pi/agent/skills/<name>/SKILL.md).",
    "",
    "Extraction rules:",
    "- A pattern qualifies only when it recurs in at least two independent sessions. One-off failures and single-session wins do not become rules.",
    "- Repeated failures and redo loops that include a failed attempt become safeguards; recoveryTools (redo loops with ≥1 failure that eventually succeeded) become recovery guidance; the habits of clean sessions become rules. Note: redoLoops alone are not failure-gated — identical successful re-runs also count.",
    "- If the archive spans unrelated projects, focus on the project with the most sessions and say so in the provenance section.",
    "- Every rule and safeguard states: TRIGGER (when it applies), ACTION (what to do), and NON-APPLICABILITY (when it does not apply).",
    "- Phrase rules positively — state the target behavior; keep a prohibition only for a hard guardrail.",
    "- Never invent capabilities or patterns the data does not support.",
    "",
    "Frontmatter (must validate):",
    "- name: lowercase a-z, 0-9, hyphens only; 1-64 chars; no leading, trailing, or consecutive hyphens; derived from the dominant project or pattern.",
    "- description: max 1024 chars; front-load one leading word and include explicit trigger phrasing (\"Use when...\") so the skill fires reliably.",
    "",
    "Structure:",
    "- One short section naming the leading word and what the skill governs (1-3 sentences).",
    "- RULES — repeated wins, as steps with checkable completion criteria or flat reference.",
    "- SAFEGUARDS — guardrails from repeated failures.",
    "- PROVENANCE — a section at the end, prefixed with \"DELETE THIS SECTION BEFORE SAVING:\", listing each rule's evidence: session titles or ids, the session counts behind it, and a confidence label (strong: 3+ sessions, moderate: 2 sessions, suggested: inferred). The skill body itself stays citation-free.",
    // Archive-scoped draft: slightly higher cap — patterns span many sessions.
    "- Keep the file lean: no filler, no generic advice the agent would follow anyway, at most 10 rules and safeguards combined.",
  ].join("\n");
}

export type SaveStateMode = "next" | "continue";

export interface SaveStateInput extends SessionPromptInput {
  entryId: string;
}

/** Archive-level prompt review: samples sessions per project and reviews
 *  the user's prompt-writing against the outcomes the thinking paid for. */
export function promptReviewPrompt(origin: string): string {
  return [
    "You are reviewing the prompts of a person who uses pi, a local AI coding assistant, by sampling their session archive, served by a local read-only website (Thinking View).",
    "",
    `Read the index yourself: ${origin}/api/sessions  (JSON — one object with sessions, models, dirs, totals, and failureSignatures).`,
    "Pick up to two of the most recent sessions per project directory, at most eight sessions total. Skip agent-only and subagent runs — their digests have turns without user prompts.",
    `Fetch each sampled session's digest: ${origin}/api/distill/<id>  (JSON — per-turn user prompts, thinking, answers, tool calls and outcomes, per-turn flags, signatures; main branch). Fetch the full transcript only to follow up on a truncated field.`,
    "The API is strictly read-only.",
    "",
    "Review the user's prompts across the sample and report:",
    "1. SAMPLE — which sessions you reviewed and why (recent, per project).",
    "2. PER PROJECT — for each project with 2+ sampled sessions: what the prompts there do well and where they cost the assistant (cite session titles and entry ids).",
    "3. PATTERNS — the user's prompt-writing style overall: strengths and weaknesses, ranked by impact.",
    "4. TOP 3 — the three changes to prompt style with the biggest expected impact, each with a rewritten example grounded in a real prompt from the sample.",
    "5. GUESSING — the most expensive guess the assistant had to make across the sample, quoted with its session.",
    "Ground every claim in the data; quote prompts exactly. If a sampled session is ambiguous, say so.",
  ].join("\n");
}

/** Choose a code fence the content cannot close early (same trick as the
 *  Markdown exporter): if the content contains a ``` run, the fence grows. */
function fenceFor(content: string): string {
  let fence = "```";
  while (content.includes(fence)) fence += "`";
  return fence;
}

/** Third-reviewer prompt: two models reviewed the same session; this agent
 *  fetches the digest and decides who is right, claim by claim. */
export function duelAdjudicationPrompt(input: {
  origin: string;
  sessionId: string;
  verdictA: string;
  verdictB: string;
}): string {
  const fa = fenceFor(input.verdictA);
  const fb = fenceFor(input.verdictB);
  return [
    "You are the third reviewer in a duel: two models reviewed the same pi session independently. You decide who is right, claim by claim.",
    "",
    `Fetch the session digest: ${input.origin}/api/distill/${input.sessionId}  (JSON — per-turn prompts, thinking, answers, tool calls and outcomes, flags). Fetch the full transcript (${input.origin}/api/sessions/${input.sessionId}) only when the digest does not settle a claim.`,
    "The API is strictly read-only.",
    "",
    `Reviewer A's verdict:`,
    fa,
    input.verdictA,
    fa,
    "",
    `Reviewer B's verdict:`,
    fb,
    input.verdictB,
    fb,
    "",
    "Report:",
    "1. DISAGREEMENTS — every claim where A and B differ, quoted briefly.",
    "2. EVIDENCE — for each disagreement, which reviewer's claim the digest supports, with entry ids.",
    "3. MERGED VERDICT — the final verdict against the user's request: good, mixed, or poor, in one line, naming request-fit then the 2–4 deterministic signals that matter most.",
    "4. UNRESOLVED — what the digest cannot decide.",
    "Prefer claims about what was delivered vs what was asked over process-only claims. Ground every claim in the digest; never split the difference without evidence.",
  ].join("\n");
}

/** Archive-level synthesis: merges the saved distillation corpus into
 *  per-project playbooks and gap analysis. */
export function distillSynthesisPrompt(origin: string): string {
  return [
    "You are synthesizing the distillation corpus of a person who uses pi, a local AI coding assistant, served by a local read-only website (Thinking View).",
    "",
    `Read the corpus: ${origin}/api/distills  (JSON — saved distillation reports with session ids, variants, reviewer models, and citation summaries).`,
    `Read individual reports: ${origin}/api/distills/<id>  (JSON — the full report plus a citation check that validates every cited entry id against the source session).`,
    `Cross-reference the session index: ${origin}/api/sessions  (JSON — cwd, models, totals).`,
    "The API is read-only except for saving and deleting distillations, which you will not do.",
    "",
    "Synthesize per-project playbooks from the corpus:",
    "1. CORPUS — how many reports exist, per project and per variant; which sessions are distilled and which are not (compare against the session index).",
    "2. PER PROJECT — for each project with 2+ reports: the reasoning moves that consistently worked (cited across reports), the failures that recur, and the user's prompt patterns. Cite report ids and entry ids.",
    "3. AGREEMENT — which claims repeat across independent reports (strong signal) and which contradict each other (flag both, name the reports).",
    "4. SKILLS — the strongest cross-project patterns, phrased as ready-to-save skill candidates (name + trigger only, one line each).",
    "5. GAPS — the sessions that would benefit most from a distillation (large, recently updated, not yet distilled) and projects with no reports yet.",
    "Ground every claim in the corpus; say plainly when the corpus is too small to conclude anything.",
  ].join("\n");
}

/** Prompt for a saved moment (a bookmark on an entry): resume the work from
 *  a frozen point, or duel the transcript — propose the move the model
 *  should have made with the future hidden. */
export function saveStatePrompt(input: SaveStateInput, mode: SaveStateMode): string {
  const modelList =
    input.models.length > 0
      ? `Models used: ${input.models.join(", ")}`
      : "Models used: (none recorded)";
  const header = [
    "You are analyzing a recorded session of pi, a local AI coding assistant that runs on this machine, from a frozen point in time.",
    "",
    "Fetch the transcript with a freeze point — the server returns it truncated at the saved entry:",
    `1. Fetch: ${input.origin}/api/sessions/${input.sessionId}?until=${encodeURIComponent(input.entryId)}  (JSON — the transcript ends at entry ${input.entryId})`,
    "2. If that URL does not respond, tell me to start the Thinking View app and retry.",
    "3. The API is strictly read-only.",
    "",
    `Session: ${input.title}`,
    `Working directory: ${input.cwd}`,
    modelList,
    `Started: ${input.createdAt}`,
    ...(input.parentSessionId
      ? [`Forked from a parent session — fetch it for context: ${input.origin}/api/sessions/${input.parentSessionId} (read it especially when the task in this session is unclear).`]
      : []),
  ].join("\n");

  if (mode === "next") {
    return [
      header,
      "",
      "Your task — the counterfactual duel:",
      `1. FROZEN PRESENT — everything after entry ${input.entryId} is unseen to you. Treat that entry as the present moment.`,
      "2. PROPOSE — the single next move the assistant should make from that exact state: the reasoning, the tool call with arguments, or the question back to the user. Justify it with only the evidence available up to the freeze point.",
      "3. COMPARE — then fetch the full transcript (same URL without ?until) and read what the assistant actually did next.",
      "4. VERDICT — was the actual move better, worse, or equal to yours? What information was it missing that you had, or vice versa? What should it have done differently?",
      "Be concrete and cite entry ids. If the frozen state is mid-disaster, say what the recovery move should have been.",
    ].join("\n");
  }

  return [
    header,
    "",
    "Continue the work from the frozen state as if the session had ended there:",
    "1. CURRENT STATE — what exists at that point (files changed, commands run, artifacts produced).",
    "2. COMPLETED — what is finished and verified.",
    "3. OUTSTANDING — remaining work, in priority order.",
    "4. FIRST ACTION — the concrete next step, including the exact command if one is needed.",
    "5. RISKS — errors, failed commands, questionable decisions, or security concerns visible up to the freeze point.",
    "Ground every claim in the transcript and cite entry ids. Never invent details.",
  ].join("\n");
}
