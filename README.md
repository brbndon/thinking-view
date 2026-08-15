# Thinking View

A read-only inspector for [pi](https://github.com/earendil-works/pi-mono) session
files. Browse every past conversation and watch live ones, with the model's
reasoning rendered as collapsible ember-glow blocks alongside its answers.

Built to answer one question: **what was the model actually thinking?**

> This is a local-first tool: the server binds to `127.0.0.1` only, it never
> writes to your session files, and no data ever leaves your machine. There
> is no account, no telemetry, no cloud.

## Screenshots

| Session browser | Session detail |
| --- | --- |
| ![Session browser](screenshots/list.png) | ![Session detail](screenshots/session.png) |

| Sample session | Guide |
| --- | --- |
| ![Sample session](screenshots/demo.png) | ![Guide](screenshots/guide.png) |

## Try it in two minutes — no pi required

Thinking View reads pi session files, but you don't need pi (or any sessions
at all) to see how it works:

```bash
npm install
npm run sample          # generates a sample session into ./samples
PI_SESSIONS_DIR=./samples npm run dev
```

Open http://127.0.0.1:3000 — you'll see a realistic session (reasoning
blocks, tool calls, an abandoned branch, model switches, compaction) rendered
through the real UI. There's also a built-in walkthrough at
[`/guide`](http://127.0.0.1:3000/guide) and a click-through demo at
[`/demo`](http://127.0.0.1:3000/demo).

With a real pi installation, just:

```bash
npm run dev
```

## What you get

- **Session browser** (`/`) — all sessions grouped by project directory,
  searchable by prompt text, filterable by model, project, and process
  health (`clean` / `messy` / `looping`). Each row shows models used,
  failed/redo/recovery/churn chips, a harvested mark, message count,
  tokens, cost, a "% thought" bar, and a Harvest button. Process labels
  describe the *tool loop* (failures, redos, recoveries), not whether
  the model answered the question.
- **Session detail** (`/session/<id>`) — the transcript. Reasoning blocks are
  collapsed by default; expand one to read the full chain of thought in warm
  mono type. Tool calls and outputs are collapsible, model switches and
  compactions are marked inline, abandoned branches are indented and tagged.
  The page shows the process label and the latest Harvest report.
- **Thinking only** — a trace mode that filters the timeline to just the
  reasoning, with each conclusion dimmed beneath its thinking block.
- **Reasoning outline** — a clickable index of every reasoning step in the
  session (model, first line, size); jump straight to any block to read the
  route the model took.
- **Divergence map** — every abandoned branch listed with its fork point,
  size, and whether it was cleanly eliminated (summarized) or silently
  starved (never resolved); jump straight to the fork.
- **Save-states** — hover any entry and click the ⚑ marker to bookmark a
  moment (stored in this browser only, never in your session files). Each
  saved moment can continue the work from that exact point via a frozen
  transcript, or duel it: an agent proposes the move the assistant should
  have made, with the future hidden.
- **Distillation corpus** (`/distills`) — paste the reports your
  third-party agents produce into a local corpus (the app's only write
  surface — session files are never touched). Every saved report is
  **citation-checked**: each cited entry id is validated against the real
  session, unknown id-shaped tokens are flagged, and every verified id is a
  deep link straight to that reasoning block. A **duel** view compares two
  reviewers on the same session (verified-citation diff plus a third-agent
  adjudication prompt), and a **synthesis prompt** merges the whole corpus
  into per-project playbooks.
- **Thinking truncation** — reasoning blocks longer than 6,000 characters
  render only their start with a "show full reasoning" button; the "full
  reasoning" toggle uncaps every block at once.
- **Export** — the session page downloads the current view as Markdown:
  the thinking trace (every reasoning block with the prompts that preceded
  it) or the full transcript (answers, tool calls, outputs, markers).
- **Live mode** — when a session is still being written, the page streams new
  entries over SSE (amber flash on arrival, auto-scroll if you're at the
  bottom, pulsing ember dot while recording).
- **Guide** (`/guide`) — a plain-language walkthrough for people who have
  never used an AI assistant: what a session is, what reasoning is, what
  every element and number means, plus a glossary. Hover the small "?" marks
  anywhere in the UI for one-line explanations of the terms.
- **Sample session** (`/demo`) — a made-up conversation rendered through the
  real timeline, so newcomers can click through reasoning blocks, tool calls,
  branches, and markers before they have real sessions.
- **Copy prompts** — on every session page, the "copy prompt" button
  generates a ready-made prompt for a new agent session: the agent reads the
  transcript from the local JSON API and either determines intent, runs a
  performance post-mortem (why the assistant did well or poorly, with every
  claim evidence-cited), distills a **win distillation** (extracts what the
  model delivered, scores it against the user's request, then keeps only the
  reasoning moves that caused a good fit), reviews the **user's prompts**
  (clarity, what the thinking had to guess, and a rewrite for each prompt),
  distills a ready-to-save SKILL.md draft,
  explains it in plain language, produces a resume brief, runs a security
  review, or writes release notes. The home page has a matching "archive
  prompt" for the whole store, an "archive skill draft" that distills a
  cross-session SKILL.md from patterns that recur across sessions, an
  "archive prompt review" that samples recent sessions per project and
  scores your prompt-writing against the outcomes, and per-project prompts
  for each directory group.
- **UI scale** — the zoom control in the top bar (90–125%, default 110%)
  scales the whole interface; your choice is remembered across visits and
  stacks with your browser's own zoom.

## Handing a session to another agent

Transcripts can be megabytes; pasting them into a chat is impractical.
Instead, the copy-prompt buttons produce a self-contained prompt that points
another agent at the local read-only API, and the agent fetches the data
itself (one `curl`).

The generated prompt always contains:

- the exact URL of the transcript: `http://127.0.0.1:3000/api/sessions/<id>`
- the exact URL of the compact digest: `http://127.0.0.1:3000/api/distill/<id>`
  — the main branch grouped into turns, each user prompt paired with the
  thinking, the answer, the tool calls and their outcomes, per-turn flags,
  failure signatures, and the divergence map. Newer variants (win
  distillation, prompt review) fetch the digest first; every prompt can
  fall back on the full transcript.
- session context (title, working directory, models, start time, parent
  session when forked)
- grounding rules (cite evidence, distinguish plans from actions, say when
  the data is ambiguous, never invent)
- the variant's task: **harvest** (request → delivered output → fit →
  verdict → reusable moves if good/mixed → a SKILL.md if it earned one,
  then `POST /api/distills` with `variant: "Harvest"` so the report
  lands back on the session), **determine intent**, **post-mortem**,
  **win distillation**, **prompt review**, **duel verdict**, **skill
  draft**, **explain like I'm new**, **resume this work**, **security
  review**, or **release notes**.
- the skill-draft variant emits a complete, validated SKILL.md (rules with
  triggers, safeguards, and a provenance section to delete after review),
  meant to be saved to `~/.pi/agent/skills/<name>/SKILL.md`.
- Save-state bookmarks generate their own prompts: **what next?** (the
  counterfactual duel — propose the move the assistant should have made,
  with the future hidden) or **continue** (resume the work from the frozen
  point). Both fetch the transcript with `?until=<entryId>`, so the server
  freezes it at the saved moment.

The archive prompt (`⧉ copy archive prompt` on the home page) does the same
for the whole store via `GET /api/sessions`; each project group has its own
`⧉ copy project prompt` scoped to one working directory. Both mine the
per-session `signatures` and the archive `failureSignatures` aggregate to
surface recurring failure patterns — the raw material for the skill-draft
variant. The `⧉ copy skill draft` button runs the same mining but outputs a
complete cross-session SKILL.md instead of a report. The `⧉ copy prompt
review` button samples recent sessions per project and reviews your prompt-
writing against the thinking; the `⧉ copy synthesis prompt` button
synthesizes the saved distillation corpus into per-project playbooks
(agreements, contradictions, skill candidates, gaps). On `/distills` the
saved reports are listed with citation checks and a duel view; the
adjudication prompt (`⧉ copy adjudication prompt`) hands two conflicting
verdicts to a third agent that fetches the digest and decides who is right.

Because the server binds to 127.0.0.1, only agents on this machine can reach
it — the prompts work as-is in any local pi session.

## Auditing reasoning: outline, truncation, export

Three features make the reasoning examinable, not just visible:

- **Outline** — the panel above the transcript lists every reasoning block
  in the current view; clicking an item scrolls to it. A quick read of the
  "route" the model took, including abandoned branches in "all entries".
- **Truncation** — blocks longer than 6,000 chars (`THINKING_TRUNCATE_CHARS`
  in `src/lib/filter.ts`) render only their start with a per-block "show
  full reasoning" button; the toolbar's "full reasoning" toggle disables the
  cap session-wide. This also keeps huge sessions fast, since 100k-char
  blocks never hit the DOM unless asked for.
- **Export** — the "export" menu downloads Markdown of the current view
  (respecting main branch / all entries and thinking-only):
  - `thinking-<slug>.md` — the thinking trace: every reasoning block with
    the prompt that preceded it as context, plus model markers.
  - `transcript-<slug>.md` — the full conversation: prompts, reasoning,
    answers, tool calls with JSON arguments, tool outputs, compaction and
    branch summaries, labels.

Both formats start with a metadata header (title, project, models, dates,
stats) so exported files stand alone as an audit record. Code fences are
auto-escaped so reasoning and tool output containing backticks never breaks
the document.

## Divergence map and save-states

- **Divergence map** — every abandoned branch in the session: fork point,
  size, tools used, and whether pi cleanly *eliminated* it (a
  `branch_summary` closes it) or silently *starved* it. The **fork ↷**
  button on a card jumps to the moment the path left the main branch
  (always visible in the main view).
- **Save-states** — the ⚑ on a message/compaction/branch summary bookmarks
  that moment in this browser only. From the panel: jump, **what next?**
  (counterfactual duel via `?until=`), or **continue** (resume from the
  freeze). On touch devices the ⚑ is always visible; on hover-capable
  pointers it appears on hover.

## How it works

Pi stores every session as a JSONL file under `~/.pi/agent/sessions/`,
organized by working directory. Each line is an entry: messages with typed
content blocks (including `thinking` blocks — the full chain of thought is
persisted), model changes, thinking-level changes, compactions, and branches.

The server in this app is a **raw line parser**, not the pi SDK:

- Only complete lines (ending in a newline) are parsed, so a file being
  written by a live pi session is always safe to read.
- Entries form a tree via `id`/`parentId`; the last entry is the leaf, and the
  path from leaf to root is the "main branch".
- Live updates: `fs.watch` on the file plus a size-polling fallback, streamed
  to the browser as Server-Sent Events. Snapshot events are authoritative
  (replace), delta events append. Truncation or file replacement (atomic
  rename, in-place rewrite) is detected — by size, inode, and a tail-byte
  sanity check — and re-emitted as an authoritative snapshot, never a delta.

## Data safety

**Read-only toward sessions, always.** The app never writes to session
files. The only writes in the whole codebase are to `npm` caches, Next's
build output, and the distillation corpus you explicitly opt into
(`DISTILLS_DIR`, default `~/.pi/thinking-view/distills`) — saving and
deleting reports there via `/distills` or the API.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PI_SESSIONS_DIR` | `~/.pi/agent/sessions` | Session store to inspect (relative paths work) |
| `DISTILLS_DIR` | `~/.pi/thinking-view/distills` | Distillation corpus store (the app's only write surface; created on first save) |
| `PI_WATCH_POLL_MS` | `1500` | Live-view fallback poll cadence (ms); tests use a small value |

The UI scale (90–125%, default 110%) is a per-browser setting stored in
`localStorage` — no environment variable needed.

## API

- `GET /api/sessions` — all sessions with stats, model/dir aggregates, and a
  `failureSignatures` archive aggregate; every session carries a
  `signatures` object (failed calls, error-marked outputs, redo loops,
  recovery loops, file churn, compactions, branch summaries, off-main
  entries) so agents can mine recurring failure patterns across sessions,
  plus `process` (`{ label, reasons }`) computed from those signatures
- `GET /api/sessions/<id>` — full session (id is base64url of the path
  relative to the session dir); append `?until=<entryId>` to freeze the
  transcript at an entry (truncated, main branch *and* stats/signatures
  recomputed from the cut so agents never see future totals). Includes
  `process` (`{ label, reasons }`) computed from signatures
- `GET /api/distill/<id>` — a deterministic distillation digest: the main
  branch grouped into turns, each pairing the user prompt with the
  assistant's thinking, answer, tool calls and their outcomes (resolved
  through bashExecution twins / toolCallIds), per-turn flags (hadAnswer,
  closedWithAnswer, first-try success, verification moves, file edits, redos,
  recoveries), failure signatures, and the divergence map with fork turns.
  Optional params:
  `mode=digest|thinking|signals` (default digest; `thinking` drops tool
  args and output excerpts, `signals` drops transcripts, keeping flags and
  counts), `maxThinkingChars=N` (per-message thinking cap, default 50_000,
  `0` = unlimited), and `?until=<entryId>` for freezes. Capped fields are
  flagged (`thinkingTruncated` etc.) so agents know when to fetch the raw
  transcript
- `GET /api/sessions/<id>/stream` — SSE: `snapshot`, `delta`, `ping` events
- `GET /api/distills` — the distillation corpus: every saved report with
  provenance (session, variant, reviewer model) and a citation summary
  (verified/unknown entry-id counts). Newest first; bodies omitted.
  Pass `?sessionId=` to list only reports for one session
- `POST /api/distills` — save a report: `{ sessionId, variant, model?,
  text }`. The app's only write surface; writes to `DISTILLS_DIR`, never
  to session files
- `GET /api/distills/<id>` — one report with the full citation check
  (which cited entry ids exist in the session, which id-shaped tokens do
  not) and the session's entry ids for client-side deep links and duels
- `DELETE /api/distills/<id>` — remove one report from the corpus

### Signature limits (read before mining)

- **`redoLoops`** count any identical tool+args re-invocation (2nd+),
  including intentional re-reads and successful re-runs — they are **not**
  failure-gated. Argument key order is canonicalized so `{a,b}` and `{b,a}`
  match.
- **`recoveries`** require ≥1 failed attempt in the loop **and** a final
  success. All-successful re-runs are redos, not recoveries.
- `bashExecution` entries are pi's records of interactive `!`/`!!` runs
  (model bash tool calls are `toolCall` + `toolResult` entries). When a
  `bashExecution` exists for the same command, it is treated as the
  authoritative outcome for that command: that command's
  `toolCall`/`toolResult` pair is not counted for failures, error
  markers, or redo loops. Bash tool calls without a same-command
  `bashExecution` twin count normally — a session mixing interactive `!`
  runs with model bash calls still reports the model's own failures.
  Residual: when a model bash call and an interactive `!` run share a
  command, only the `bashExecution` outcome is counted for that command.

The JSON endpoints are deliberately agent-friendly: same-machine agents can
`curl` them directly (see "Handing a session to another agent").

## Testing

```bash
npm test
```

`node --test` runs the unit suite: parser fixtures for every entry kind,
stats aggregation (including compaction/branch-summary usage), partial-line
and truncation/replacement handling in the live watcher, path-traversal and
symlink-escape rejection (absolute and relative store dirs), parent-cycle
safety in tree computation, the id codec, the copyable prompt builders,
the distillation digest (turn grouping, outcome resolution, redo/recovery
flags, caps, modes, agent-only sessions, `?until=` freezes), citation
checks (word boundaries, 8-hex unknown tokens, linkify segments), the
corpus store (CRUD, id validation, corrupt-file tolerance) and its API
routes (save/list/verify/delete, input rejection, traversal ids), view
filtering/truncation (6,000-char boundary, surrogate-safe cuts),
fence-safe Markdown export with branch-aware prompt pairing, and a
demo-fixture round-trip test that keeps `buildDemoSession`'s stats and tree
in lockstep with `parseSession`.

CI (GitHub Actions) runs tests, typecheck, lint, and a production build on
Node 22 and 24.

## Layout

```
src/lib/sessions.ts        parser + store + live watcher (server-only)
src/lib/digest.ts          distillation digest: turns, flags, outcomes (pure)
src/lib/citations.ts       citation checks + deep-link segments (pure)
src/lib/distill-store.ts   distillation corpus store (server-only)
src/lib/ids.ts             client-safe id encode/decode
src/lib/format.ts          number/date formatting
src/lib/filter.ts          shared view logic: entry filter, truncation, anchors
src/lib/export.ts          Markdown export builder + download helper
src/lib/prompts.ts         copyable agent prompts (pure, client-safe)
src/lib/demo.ts            sample-session fixture for /demo and npm run sample
src/lib/sample.ts          fixture → pi JSONL serializer (sample data, parity test)
src/components/            ui primitives, thinking block, timeline, rows, menus
src/app/page.tsx           session browser
src/app/session/[id]/      session detail + live stream
src/app/guide/             plain-language guide
src/app/demo/              sample session
scripts/generate-sample.ts npm run sample — writes ./samples
```

## Known limitations

- Reasoning blocks are shown whole per message; pi streams thinking deltas
  but they are persisted only when a message completes.
- "Live" detection uses a 90-second staleness window; a paused session shows
  as idle until it writes again.
- Opening a very large session transfers the full entry list twice on load
  (the initial fetch plus the authoritative SSE snapshot) — a 25 MB session
  is roughly a 40 MB JSON payload per load.
- Extension `custom` entries (non-context state) are not rendered; extension
  `custom_message` entries render when `display` is not `false`.
- No write features (branching, resuming) — intentionally out of scope.

## License

MIT — see [LICENSE](LICENSE).
