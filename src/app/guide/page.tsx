import Link from "next/link";
import { Wordmark } from "@/components/ui";

/**
 * Plain-language guide for people who are new to AI assistants.
 * Server component: static content, no client JS.
 */

function Section({
  overline,
  title,
  children,
}: {
  overline: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-14">
      <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-ember-dim">
        {overline}
      </p>
      <h2 className="mb-3 font-sans text-[19px] font-semibold text-inktext">
        {title}
      </h2>
      <div className="space-y-3 font-sans text-[14px] leading-relaxed text-mute">
        {children}
      </div>
    </section>
  );
}

function Term({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="tv-surface rounded-xl px-4 py-3">
      <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-ember-dim">
        {name}
      </dt>
      <dd className="mt-1 font-sans text-[13.5px] leading-relaxed text-mute">
        {children}
      </dd>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-hairline font-mono text-[10px] text-ember-dim">
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
    </div>
  );
}

export default function GuidePage() {
  return (
    <main className="tv-shell mx-auto max-w-3xl px-5 pb-24 sm:px-8">
      {/* top bar */}
      <header className="tv-chrome sticky top-0 z-10 -mx-5 mb-14 border-b px-5 py-4 sm:-mx-8 sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center gap-4">
          <Link
            href="/"
            className="font-mono text-[12px] text-faint transition-colors hover:text-inktext"
          >
            ← sessions
          </Link>
          <Wordmark />
          <span className="ml-auto rounded border border-hairline px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
            guide
          </span>
        </div>
      </header>

      <p className="tv-eyebrow mb-4 font-mono text-[10px] text-ember-dim">field guide</p>
      <h1 className="tv-display text-[clamp(2.25rem,6vw,4rem)] font-semibold text-inktext">
        How to read this site
      </h1>
      <p className="mt-3 font-serif text-[16.5px] italic leading-relaxed text-mute">
        If you&apos;ve never used an AI assistant, this page is for you. It
        explains every element of Thinking View in plain language — what
        you&apos;re looking at, why it&apos;s there, and what&apos;s worth
        reading.
      </p>

      <div className="mt-8">
        <Section overline="start here" title="What is this?">
          <p>
            Thinking View is a small, private website that runs on your own
            computer. It reads the <em>session files</em> that{" "}
            <a
              href="https://github.com/earendil-works/pi-mono"
              className="text-ember-dim hover:text-ember"
            >
              pi
            </a>
            , an AI assistant that helps you with coding, saves automatically.
            Every conversation you have with pi becomes a file; this site is a
            way to open those files and read them.
          </p>
          <p>
            The important part: when pi answers you, it doesn&apos;t just type
            the answer. First it writes a private draft — its{" "}
            <em>reasoning</em> — where it plans, weighs options, and changes its
            mind. That draft is saved too, and Thinking View shows it to you in
            the warm amber <span className="text-ember-dim">Reasoning</span>{" "}
            blocks. That&apos;s the whole point of the site:{" "}
            <span className="text-inktext">seeing why the assistant did what it did</span>,
            not just what it did.
          </p>
          <p>
            Start with the{" "}
            <Link href="/demo" className="text-ember-dim hover:text-ember">
              sample session
            </Link>{" "}
            — a made-up conversation you can click through while you read this
            page.
          </p>
        </Section>

        <Section overline="the home page" title="The session list">
          <p>
            The home page shows every saved conversation, newest first, grouped
            by project folder. Each row shows the conversation&apos;s title (or
            your first message), which AI models were involved, how many
            messages it has, roughly how much text passed through it (tokens),
            its estimated cost, and a small bar showing how much of the
            assistant&apos;s writing was private reasoning — the{" "}
            <em>&ldquo;% thought&rdquo;</em> meter. Rows also show a process
            label (
            <span className="text-ok">clean</span> /{" "}
            <span className="text-ember">messy</span> /{" "}
            <span className="text-err">looping</span>
            ), chips for failed calls, redos, recoveries, and file churn when
            those counts are above zero, a harvested mark when a Harvest report
            exists, and a Harvest button.
          </p>
          <p>
            The search box filters by the text of your prompts. The colored
            chips below it filter by model, and the dropdown filters by project.
            You can also filter by process health and hide sessions that already
            have a Harvest report. A{" "}
            <span className="text-ember-dim">live</span> badge means that
            conversation is still being written right now.{" "}
            <span className="text-ok">clean</span> is not a compliment about the
            answer — it only describes the tool loop.
          </p>
        </Section>

        <Section overline="harvest" title="Turning a session into a skill">
          <p>
            Harvest copies a prompt you paste into a new local assistant
            session. That assistant reads this site, judges whether the
            model actually did what you asked, and — only if the session
            earned it — drafts a SKILL.md. It then saves the report back
            here. If the save does not land, paste the report on the
            session page.
          </p>
          <p>
            <span className="text-ok">clean</span>,{" "}
            <span className="text-ember">messy</span>, and{" "}
            <span className="text-err">looping</span> describe the tool
            loop — failed calls, repeated commands, recoveries — not
            whether the answer was right. A clean session can still have
            missed the question. Harvest is what decides that.
          </p>
        </Section>

        <Section overline="the session page" title="Inside a conversation">
          <p>
            Click a session to open it. The transcript reads top to bottom,
            oldest first — <em>the newest thing is at the bottom</em>. Going
            down the page, you&apos;ll meet these elements:
          </p>
          <div className="space-y-3">
            <Step n={1}>
              <p className="text-inktext">
                The title, the project folder, and the model badges
              </p>
              <p>
                Which conversation this is, which folder it happened in, and
                which AI model(s) wrote the answers. A badge like{" "}
                <span className="font-mono text-[11px] text-ember-dim">
                  deepseek-v4-flash
                </span>{" "}
                is the name of the &ldquo;brain&rdquo; that was talking.
              </p>
            </Step>
            <Step n={2}>
              <p className="text-inktext">The numbers bar</p>
              <p>
                Quick statistics — messages, tokens, cost, how much it
                reasoned, how many tools it used. Hover any{" "}
                <span className="text-faint">?</span> for a one-line
                explanation.
              </p>
            </Step>
            <Step n={3}>
              <p className="text-inktext">
                <span className="uppercase tracking-[0.12em] text-faint">
                  Prompt
                </span>{" "}
                — the messages you wrote
              </p>
              <p>
                Your side of the conversation, in a box. This is what you asked
                for.
              </p>
            </Step>
            <Step n={4}>
              <p className="text-inktext">
                <span className="uppercase tracking-[0.12em] text-ember-dim">
                  Reasoning
                </span>{" "}
                — the assistant&apos;s private thinking
              </p>
              <p>
                The amber block under each answer. It&apos;s collapsed by
                default; click it to open the full draft — the assistant
                planning, doubting, and explaining its choices. This is usually
                the most interesting thing on the page: it&apos;s the
                &ldquo;why&rdquo; behind the answer. The number on the right
                (chars · tokens) tells you how long it is. Very long blocks are
                cut at 6,000 characters to keep the page quick — click{" "}
                <span className="text-ember-dim">show full reasoning</span> to
                read the rest of one block, or flip on{" "}
                <span className="text-inktext">full reasoning</span> in the
                toolbar to uncap everything.
              </p>
            </Step>
            <Step n={5}>
              <p className="text-inktext">The answer</p>
              <p>The text the assistant wrote for you to read.</p>
            </Step>
            <Step n={6}>
              <p className="text-inktext">Tool calls — things it did on your computer</p>
              <p>
                AI assistants don&apos;t just talk; they can read files, edit
                code, and run commands. Each action is shown as a small
                collapsible row with the tool&apos;s name (like{" "}
                <span className="font-mono text-[11px] text-tool">read_file</span>{" "}
                or <span className="font-mono text-[11px] text-tool">bash</span>).
                Click to see exactly what it did — the arguments it sent and the
                output it got back. Results show{" "}
                <span className="text-ok">ok</span> in green or{" "}
                <span className="text-err">exit 1</span> in red when something
                failed.
              </p>
            </Step>
            <Step n={7}>
              <p className="text-inktext">Markers — events in the middle of the conversation</p>
              <p>
                Between messages you&apos;ll see small gray notes:{" "}
                <span className="text-faint">switched to</span> means pi changed
                which model was answering;{" "}
                <span className="text-faint">context compacted</span> means the
                conversation got very long, so older detail was folded into a
                summary to make room;{" "}
                <span className="text-faint">branch left behind</span> means an
                alternate approach was explored and dropped. These keep the
                story honest — nothing is hidden.
              </p>
            </Step>
          </div>
        </Section>

        <Section overline="the controls" title="Main branch, all entries, thinking only">
          <p>
            The two buttons at the top of the transcript change what you see.
            Pi sometimes tries several approaches in one session — it can
            follow a dead end, then back up and take another path.{" "}
            <span className="text-inktext">Main branch</span> (the default)
            shows the path that led to the final result, with abandoned
            detours collapsed to a short note.{" "}
            <span className="text-inktext">All entries</span> shows every path,
            with abandoned branches indented and tagged.
          </p>
          <p>
            <span className="text-inktext">Thinking only</span> hides
            everything except the reasoning — a trace of the assistant&apos;s
            mind across the whole session, with each answer dimmed beneath its
            thinking block. Useful for skimming what was actually going on.
          </p>
          <p>
            Too small to read comfortably? The{" "}
            <span className="text-inktext">zoom</span> control in the top bar
            scales the whole site (90–125%, default 110%) and remembers your
            choice — no need to change your browser&apos;s zoom.
          </p>
        </Section>

        <Section overline="live" title="Watching a session happen">
          <p>
            When pi is working right now, the page follows along: new entries
            arrive as they&apos;re written, flash amber, and the page scrolls
            with them if you&apos;re at the bottom. A pulsing dot and the word{" "}
            <span className="text-ember-dim">recording</span> mean pi wrote to
            this session in the last couple of minutes.
          </p>
          <p>
            A word of warning: pi can pause for a long time mid-task, and the
            page will quietly go back to saying{" "}
            <span className="text-faint">idle</span>. That&apos;s normal — the
            session isn&apos;t lost, it&apos;s just quiet. Refresh if you want
            to be sure.
          </p>
        </Section>

        <Section overline="audit" title="Outline, truncation, and export">
          <p>
            Three tools make the reasoning easy to examine, not just read:
          </p>
          <div className="space-y-2">
            <p>
              · <span className="text-inktext">Outline</span> — the panel
              above the transcript lists every reasoning step in the session:
              the model that wrote it, its first line, and its size. Click any
              step to jump straight to it. This is the fastest way to see the{" "}
              <em>route</em> the assistant took — including where it explored
              an idea and abandoned it.
            </p>
            <p>
              · <span className="text-inktext">Truncation</span> — reasoning
              blocks longer than 6,000 characters show only their start, with a{" "}
              <span className="text-ember-dim">show full reasoning</span>{" "}
              button. The <span className="text-inktext">full reasoning</span>{" "}
              toggle in the toolbar switches off the cap for the whole session.
            </p>
            <p>
              · <span className="text-inktext">Export</span> — the{" "}
              <span className="text-inktext">export</span> button downloads a
              Markdown file of the current view: the{" "}
              <span className="text-ember-dim">thinking trace</span> (every
              reasoning block, with the prompts that led to it) or the full{" "}
              <span className="text-ember-dim">transcript</span> (answers, tool
              calls, and outputs too). Abandoned branches are included only if{" "}
              <span className="text-inktext">all entries</span> is selected.
              The file is plain text — keep it, search it, share it.
            </p>
          </div>
        </Section>

        <Section overline="branches" title="Divergence map">
          <p>
            When the assistant explored an alternate path and left it behind,
            a <span className="text-inktext">divergence map</span> appears
            above the transcript. Each card is one abandoned branch: where it
            forked, how big it was, the tools it used, and whether pi cleanly{" "}
            <em>eliminated</em> it (a branch summary closed it) or silently{" "}
            <em>starved</em> it (never resolved). The{" "}
            <span className="text-inktext">fork ↷</span> button on a card
            jumps to the moment the path left the main branch (always visible
            in the main view).
          </p>
        </Section>

        <Section overline="bookmarks" title="Save-states">
          <p>
            The <span className="text-ember">⚑</span> on any message, compaction,
            or branch summary bookmarks that moment as a{" "}
            <span className="text-inktext">save-state</span>. Bookmarks live in
            this browser only — never in your session files. From the
            save-states panel you can jump back to a moment, or copy a prompt
            that hands a <em>frozen</em> transcript to a new agent session:
          </p>
          <div className="space-y-2">
            <p>
              · <span className="text-inktext">what next?</span> — the
              counterfactual duel: the agent sees the transcript only up to the
              bookmark, proposes the move the assistant should have made, then
              compares against what actually happened.
            </p>
            <p>
              · <span className="text-inktext">continue</span> — resume the work
              from that exact point, as if the session had ended there.
            </p>
          </div>
          <p>
            On a phone the ⚑ is always visible; on a desktop with a mouse it
            appears when you hover an entry.
          </p>
        </Section>

        <Section overline="privacy" title="Your data stays on your computer">
          <p>
            Everything is local. Session files live in a folder on your
            machine, the site reads them directly, and the server listens only
            on <span className="font-mono text-[11.5px] text-faint">127.0.0.1</span>{" "}
            — no other device on your network can reach it. The site{" "}
            <span className="text-inktext">never writes to session files</span>.
            It is a window, not a door.
          </p>
        </Section>

        <Section overline="tips" title="Getting the most out of it">
          <div className="space-y-2">
            <p>· Read bottom-up: the latest entry is the last word.</p>
            <p>
              · Open the Reasoning blocks — the planning, doubts, and
              self-corrections are where the real story is.
            </p>
            <p>
              · Use <span className="text-inktext">thinking only</span> to skim
              the whole session in one scroll.
            </p>
            <p>
              · When a session ends oddly, check{" "}
              <span className="text-inktext">all entries</span> — the abandoned
              branch often shows what went wrong.
            </p>
            <p>
              · Use the <span className="text-inktext">outline</span> to read
              the route at a glance — first lines of every reasoning step,
              clickable.
            </p>
            <p>
              · Export the thinking (<span className="text-inktext">export →
              thinking</span>) when you want to audit it offline, search it, or
              keep a record.
            </p>
            <p>
              · In a long session, read the{" "}
              <span className="text-faint">context compacted</span> summaries —
              they say what was trimmed.
            </p>
          </div>
        </Section>

        <Section overline="handoff" title="Give a session to another agent">
          <p>
            On every session page there&apos;s a{" "}
            <span className="text-inktext">copy prompt</span> button. It copies
            a ready-made prompt you can paste into a new pi session: the new
            agent reads the transcript itself from this site&apos;s local API,
            then either explains it in plain language, works out what you were
            trying to do, produces a brief for continuing the work, reviews it
            for security issues, or writes release notes. If the session was
            forked from an earlier one, the prompt points the agent at the
            parent session too. No copy-pasting giant transcripts by hand —
            the prompt tells the agent exactly where the data is. On the
            sessions page, the archive prompt covers everything, and each
            project group has its own prompt scoped to that folder.
          </p>
        </Section>

        <Section overline="glossary" title="Plain-English glossary">
          <div className="grid gap-2.5">
            <Term name="session">
              One saved conversation with pi, from your first message to the
              last. Everything on this site is one session or a list of them.
            </Term>
            <Term name="prompt">
              A message you wrote to the assistant — the request that starts or
              steers the work.
            </Term>
            <Term name="model">
              The specific AI &ldquo;brain&rdquo; that wrote a given answer.
              Different models have different strengths, speeds, and prices; a
              session can switch models partway.
            </Term>
            <Term name="reasoning (thinking)">
              The assistant&apos;s private draft thoughts, written before its
              answer. Saved with the session and shown here in amber blocks.
            </Term>
            <Term name="token">
              The unit models read and write in — roughly four characters. The
              token numbers are a rough sense of how much text flowed through
              the model, not an exact character count.
            </Term>
            <Term name="cost">
              Estimated US-dollar cost of the model usage in a session, based
              on token counts and each model&apos;s price.
            </Term>
            <Term name="tool call">
              An action the assistant took on your computer: reading or editing
              a file, running a command, and so on. Shown as a collapsible row
              with its arguments and result.
            </Term>
            <Term name="compaction">
              When a conversation gets very long, pi summarizes the older part
              to free up room, and marks the spot with a note. Nothing is
              deleted from the file — the summary plus the marker is just how
              the story continues.
            </Term>
            <Term name="branch">
              An alternate path the assistant explored and then left behind. The{" "}
              <em>main branch</em> is the path that led to the final result. The
              divergence map lists every abandoned branch in the session.
            </Term>
            <Term name="save-state">
              A bookmark you place on a moment in the transcript. Stored only in
              this browser. Used to jump back, continue the work from that point,
              or duel the transcript with the future hidden.
            </Term>
            <Term name="live session">
              A session pi is still writing. The page follows it in real time.
            </Term>
            <Term name="read-only">
              The site can look at session files but can never change them —
              your transcripts are safe even if this app misbehaves.
            </Term>
          </div>
        </Section>
      </div>

      <footer className="mt-6 flex flex-col items-center gap-2 border-t border-hairline pt-6 text-center font-mono text-[10px] text-faint">
        <Link href="/demo" className="transition-colors hover:text-ember-dim">
          try the sample session →
        </Link>
        <span>thinking view · read-only · ~/.pi/agent/sessions</span>
      </footer>
    </main>
  );
}
