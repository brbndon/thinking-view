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
  | "skill";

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
    desc: "what the user was trying to do — and where things stand",
    body: [
      "Determine the user's intent. Answer in four parts:",
      "1. INTENT — what was the user trying to accomplish? State it plainly in one or two sentences.",
      "2. WHAT HAPPENED — what the assistant actually did: steps taken, tools used, key decisions, with evidence from the transcript.",
      "3. OUTCOME — was the intent fulfilled? What is done, what is still missing, uncertain, or blocked?",
      "4. NEXT STEP — the single most useful thing to do next.",
      "If the intent is ambiguous, list the plausible readings and the evidence for each.",
    ].join("\n"),
  },
  postmortem: {
    label: "Post-mortem",
    desc: "why the assistant did well or poorly, evidence-cited",
    body: [
      "Review this session as a performance post-mortem of the assistant. Answer in seven parts:",
      "1. VERDICT — the assistant's overall performance: good, mixed, or poor, in one or two sentences.",
      "2. WENT WELL — what worked and WHY: the reasoning move, decision, or tool call that carried the session, with the evidence.",
      "3. WENT WRONG — what failed and WHY: for each failure, name the earliest moment it became foreseeable and cite the entry where it began.",
      "4. CAUSES — separate the assistant's contribution from everything else: prompt quality, task difficulty, missing or stale context, tool or environment failures, model limits. Label each cause proven, suggested, or speculative.",
      "5. REFUSALS — conclusions the transcript cannot support. State them explicitly and say what evidence would be needed (for example, whether a different model, prompt, or skill would have done better — do not guess).",
      "6. COMPETING EXPLANATIONS — where evidence is weak or ambiguous, give the alternative readings and the single observation that would disambiguate them.",
      "7. NEXT SESSION — the two or three concrete changes most likely to improve the next session (prompt phrasing, model choice, a skill, a workflow change), each tied to a cited success or failure above.",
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
    "2. If that URL does not respond, tell me to start the Thinking View app and retry.",
    "3. The API is strictly read-only — you can inspect freely, but nothing on it can be changed.",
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
  return [
    preamble(input),
    "",
    SHARED_RULES,
    "",
    SESSION_PROMPT_VARIANTS[variant].body,
  ].join("\n");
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
