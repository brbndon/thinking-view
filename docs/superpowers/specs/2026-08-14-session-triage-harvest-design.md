# Session triage and wired harvest

Date: 2026-08-14
Status: approved design
Branch: `ui/calm-precision`

## Goal

A visitor (or a tweet reader who cloned the repo) can, in the first 30 seconds and without another agent running, see which coding sessions look clean, messy, or looping — and which ones already produced a harvest. One action, Harvest, hands a local agent a single job: score the session against the user's request, and if it earned a good or mixed verdict, emit a SKILL.md. The agent posts the report back. The session page shows it.

The list is the triage. Harvest is the payoff. Fit is never claimed by the list.

## Job to be done

People who use AI coding sessions need to know:

- which sessions look healthy vs stuck
- what the model failed at, redid, or recovered from
- which sessions are worth turning into a skill (commands or a whole workflow)

They do not need another distillation type in the copy-prompt menu. They need the existing signals on screen, and one harvest loop that lands on the session.

## Constraints

- Local-first: no in-app LLM, no API key, no data leaving the machine except what the user already does by pasting a prompt into a local agent (pi).
- Session files stay read-only. Harvests write only to `DISTILLS_DIR` via `POST /api/distills`.
- Process labels are deterministic and computed from `signatures` already on every session. Do not run the digest over the list.
- Stay pi-only. No importers for Claude Code, Codex, or Cursor.
- Do not change the bodies of existing prompt variants (`wins`, `intent`, `postmortem`, `skill`, …). Harvest is a new variant that composes the win pipeline + skill-or-stop + save instructions.

## Architecture

Three small units, each independently testable:

1. **`scoreProcess(signatures)`** — pure function. Input: `FailureSignatures`. Output: `{ label, reasons }`. No I/O.
2. **`harvest` prompt variant** — string builder next to the existing session prompts. Input: same `SessionPromptInput`. Output: one prompt that fetches the digest, writes the report, and POSTs it.
3. **Harvest presence** — a session is harvested when the corpus has at least one report whose `variant` is exactly `"Harvest"` and whose `sessionId` matches. Newest Harvest report is the one the session page shows.

The distill store, citation checker, and same-origin POST guard stay as they are. Curl from a local agent has no `Origin` header and is already allowed.

```
list / session header
        │
        ▼
 signatures ──► scoreProcess() ──► clean | messy | looping
        │
        ▼
 Harvest click ──► copy harvest prompt ──► local agent
                                              │
                         GET /api/distill/<id>│
                                              ▼
                                    report + optional SKILL.md
                                              │
                         POST /api/distills   │  (fallback: paste on session)
                                              ▼
                         variant: "Harvest" in DISTILLS_DIR
                                              │
                    list mark · session panel ◄┘
```

## Process health

File: `src/lib/process.ts` (new). Called from the sessions list payload so the list, the session page, and any agent reading `GET /api/sessions` share one label.

`ProcessLabel` is `"clean" | "messy" | "looping"`.

`ProcessScore` is `{ label: ProcessLabel; reasons: string[] }`. `reasons` is a short, deterministic list of which rules fired (for tests, tooltips, and agents). Empty when clean.

Rules, in this order:

**looping** when any of:

- `recoveries >= 2`
- `failedCalls >= 3` and `redoLoops >= 3`
- `failedCalls >= 2` and the highest `churnFiles` count is `>= 6`

**messy** when not looping and any of:

- `failedCalls >= 1`
- `recoveries === 1`
- `redoLoops >= 3`

**clean** otherwise.

What must not drive the label:

- Redos alone below 3 (successful re-reads).
- File churn alone (a good session often edits the same file many times).
- `errorOutputs` (heuristic text match). Show nowhere as a label input.
- `offMainEntries` / branches (the existing “branched” chip stays).
- `compactions`.
- Digest flags (`hadAnswer`, `closedWithAnswer`). Those stay harvest-only.

Live sessions use the same rules. The existing live badge stays and does not replace the process label.

A session with no tools and no failures is clean. That is correct: the list is not claiming the work was good, only that the process did not snag.

## List (triage)

Home orientation copy (replace the current “The work behind the work” block). Do not say sessions “shipped” or “earned a skill” — that is harvest’s job:

- Eyebrow stays in the current voice: `session archive · read only`
- Display line: `Which sessions ran clean.`
- Deck: `See which conversations spun, and harvest the reusable bits.`

Each `SessionRow` keeps title, date, models, cost, and the desktop `% thought` bar. Add:

- Process label, colored: `clean` uses the existing ok token, `messy` uses ember, `looping` uses the existing err token.
- Chips only when the count is `> 0`: `{n} failed`, `{n} redos`, `{n} recovered`, and the top churn file as `{basename}×{count}`.
- Harvested mark when the session has a Harvest report. The list already polls `/api/sessions` every 8 seconds; also fetch `/api/distills` on that cadence (or join once per poll) so the mark appears without a dedicated wait state on the list.
- **Harvest** button on the row. It copies the harvest prompt and does not navigate. `stopPropagation` so the row link does not fire.

Filters, next to model/project:

- Process: all / clean / messy / looping (single select, default all).
- Toggle: `not harvested` (default off).

Default sort stays recency. No new sort modes.

Archive copy-prompt buttons stay at the bottom of the page. The list itself has one action: Harvest.

## Harvest prompt

New `SessionPromptVariant`: `"harvest"`.

Label: `Harvest`. Desc: `verdict against the request, then a skill if it earned one`.

Body, in this order:

1. Prefer the digest (`GET /api/distill/<id>`). Fetch the full transcript only for a truncated field or an abandoned branch. Same digest-first rule as win distillation.
2. Run the win pipeline unchanged in spirit: REQUEST → DELIVERED → FIT → VERDICT → MOVES (only if good/mixed) → COSTS / KEEP. If FIT is missed/wrong, or the verdict is poor with nothing reusable, explain why nothing is worth keeping, and do not emit a skill.
3. If the verdict is good or mixed: emit one SKILL.md, same extraction rules and frontmatter constraints as the current `skill` variant (trigger / action / non-applicability, provenance section to delete, at most 8 rules and safeguards combined).
4. Save the entire report (verdict sections plus skill, or the stop paragraph) via:

```
POST {origin}/api/distills
Content-Type: application/json

{ "sessionId": "<id>", "variant": "Harvest", "model": "<reviewer model if known>", "text": "<full report>" }
```

If the POST fails, print the full report so the user can paste it. Do not ask the user to save it unless the POST failed.

`sessionId` is the encoded route id (same id as `/session/<id>` and `/api/distill/<id>`).

Menu order on the session page: Harvest is a standalone primary button, not an item inside “copy prompt ▾”. The existing menu keeps its current variant order and does not gain a duplicate Harvest item.

## Session page (payoff)

Header (identity + stats bar) shows the same process label and chips as the list.

Primary control: **Harvest** (copy the harvest prompt). Existing **copy prompt ▾** and export stay beside it.

Harvest panel, below the stats bar and above the outline / transcript:

- **None** — one sentence: harvest scores delivery against the request and, if the session earned it, drafts a SKILL.md. Harvest button. Paste fallback is collapsed.
- **Waiting** — entered only when Harvest is clicked on this page. Poll `GET /api/distills?sessionId=<id>` every 2 seconds for 90 seconds. Copy is already done. Paste fallback is expanded. If nothing arrives, return to None (paste still available). Do not poll forever.
- **Saved** — look up the newest list item with `variant === "Harvest"` from `GET /api/distills?sessionId=<id>`, then fetch `GET /api/distills/<id>` for the body and citation check. Render that text with the existing entry-id deep links used on `/distills`. Link to `/distills`. If the user harvests again, newest wins in this panel; older Harvest reports remain in the corpus.

List Harvest does not put the session page into Waiting (the user never left the list). The list harvested mark appears on the next poll.

Transcript, reasoning outline, divergence map, and save-states are unchanged.

`/distills` remains the corpus UI. Harvests are ordinary reports with `variant: "Harvest"`. No new store, no structured parse of verdict/skill fields.

## API

### `GET /api/sessions`

Each session object already includes `signatures`. Add:

```ts
process: { label: "clean" | "messy" | "looping"; reasons: string[] }
```

Computed with `scoreProcess(session.signatures)` wherever entry stats are assembled (`computeEntryStats` or its caller), so both `GET /api/sessions` summaries and `GET /api/sessions/<id>` (including `?until=` freezes) carry the same `process` object. A freeze recomputes it over the cut prefix, same as signatures today.

### `GET /api/distills?sessionId=`

Optional query. When present, return only reports whose `sessionId` equals that string. Invalid or empty value is ignored (return all), so existing clients do not break. Bodies stay omitted on the list endpoint.

### `POST /api/distills`

Unchanged. Harvest is a new client of the existing write surface (`MAX_TEXT_CHARS` 1_000_000, same-origin guard, unknown session rejected).

### `GET /api/distill/<id>`

Unchanged. The harvest prompt is a new client of the digest.

## Error handling

- Harvest copy failure: same “copy failed” treatment as the existing prompt menu. Do not enter Waiting.
- Agent never POSTs: session panel leaves Waiting after 90 seconds; paste fallback saves through the same POST as the agent would have used.
- Paste with empty text: do not save.
- Session deleted after a harvest: corpus keeps the report (already true: `relPath` snapshot). Harvested mark on the list simply will not find a matching live session.
- Corrupt distill files: already skipped by the store; ignore them for harvested marks.

## Tests

- `src/lib/process.test.ts`: clean empty signatures; messy on one failed call; messy on one recovery; messy on 3 redos and 0 failures; looping on 2 recoveries; looping on 3 failures + 3 redos; looping on 2 failures + churn 6; churn-only (e.g. one file ×8, 0 failures) is clean; 2 redos and 0 failures is clean.
- `src/lib/prompts.test.ts`: harvest prompt fetches the digest first, includes the POST URL and `variant: "Harvest"`, includes the win pipeline headings, emits skill rules, and tells the agent to stop without a skill when the verdict is poor.
- Distills list route: `?sessionId=` returns only that session’s reports; omitted query returns all.

No new browser/E2E suite. Manual check: list labels + chips, row Harvest copies and does not navigate, session Harvest enters Waiting, paste fallback saves, harvested mark appears.

## Docs in this slice

- README “What you get” / session browser: process labels, chips, harvest.
- README “Handing a session to another agent”: harvest variant and the POST-back.
- `/guide`: a short section defining clean / messy / looping and harvest. Do not claim the label is a quality score of the answer.

## Out of scope

- Calling a model from Thinking View
- Parsing harvest text into structured fields (verdict, fit, skill markdown)
- Importers for other coding agents
- New distillation types besides `harvest`
- Changing existing prompt variant bodies
- Computing the digest on the list index
- New list sort modes
- Writing to session files
- Auto-harvesting the archive
- Regenerating marketing screenshots (do it after the UI exists, not in the first implementation commit)

## Success

- A first-time visitor can name the messy and looping sessions without opening one.
- Harvest is the obvious action; the other prompts are still there.
- A harvest report appears on the session it came from without a detour through `/distills`, via POST or paste.
- The list never says a session “succeeded.” It says the process looked clean, messy, or looping.
- The tweet this supports: scan your coding sessions, see which ones spun, harvest a skill from the ones that earned it.
