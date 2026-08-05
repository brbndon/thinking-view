/**
 * A made-up session used by the /demo page so newcomers can explore the
 * interface (reasoning blocks, tool calls, branches, markers) before they
 * have real pi sessions. Client-safe: only plain data + computeTree.
 */
import { computeTree } from "./tree.ts";
import { computeFailureSignatures } from "./signatures.ts";
import type { ParsedEntry, ParsedSession, Usage } from "./sessions";

const T0 = "2025-06-01T09:12:00Z";
const at = (min: number) =>
  new Date(new Date(T0).getTime() + min * 60_000).toISOString();

function usage(input: number, output: number, cost: number): Usage {
  return {
    input,
    output,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: input + output,
    cost: {
      input: cost * 0.6,
      output: cost * 0.4,
      cacheRead: 0,
      cacheWrite: 0,
      total: cost,
    },
  };
}

export function buildDemoSession(): ParsedSession {
  const E: Omit<ParsedEntry, "depth" | "onMain">[] = [
    // e1 — the user's request
    {
      id: "e1",
      parentId: null,
      timestamp: at(0),
      kind: "message",
      role: "user",
      text:
        "Add a dark mode toggle to the settings screen. Users should be able to switch between light and dark, and the choice should still be there after they reload the page.",
    },
    // e2 — assistant plans, answers, and reads the settings file
    {
      id: "e2",
      parentId: "e1",
      timestamp: at(1),
      kind: "message",
      role: "assistant",
      model: "anthropic/claude-sonnet-4",
      provider: "anthropic",
      usage: usage(2_400, 700, 0.008),
      stopReason: "tool_use",
      thinking:
        "The settings screen currently has a light-only theme with colors hardcoded in CSS variables. The cleanest approach is a `theme` state in the settings component that toggles a `data-theme` attribute on the document root, with both palettes already defined in the stylesheet.\n\nPersisting with localStorage is the obvious choice — synchronous, zero dependencies, and the existing codebase has no state library. I should read the current settings file first to see how the screen is structured and where the toggle belongs in the layout.\n\nOne thing to be careful about: the stored theme should be validated against the two known values before applying, so a corrupted localStorage entry can't break rendering.\n\nBefore I commit to the data-theme approach, I need to verify the stylesheet actually defines dark palettes keyed on `[data-theme='dark']`. The last time I worked in this project the design tokens lived in the root `variables.css`, and I remember the app shell uses them directly without any theme switching logic. If the dark palette doesn't exist yet, I'll have to define it myself — which means choosing the colors, and that's a product decision I should flag to the user rather than guess at. Let me read the stylesheet along with the settings file to check.\n\nThere's also a first-paint concern: if the theme is applied from a `useEffect`, the page renders in light mode first and flips to dark after mount — a visible flash on every reload for dark-mode users. The standard fix is an inline script in the document head that reads localStorage before React hydrates and sets the attribute immediately. That's a small, well-understood pattern, but it does add a script tag to the layout, which touches code outside this component. Given this is a settings-screen task, I could keep the change contained and accept the flash for now, noting the trade-off — or do the inline script properly. I'll decide after seeing how the layout is structured.\n\nEdge cases worth handling: localStorage can throw in private browsing modes with storage disabled, so the read/write should be wrapped in a try/catch and fall back to the light theme. The toggle should also respond to the user's system preference as a default when nothing has been stored yet — `prefers-color-scheme: dark` is a cheap progressive enhancement, though it can surprise users who expect the app to remember their explicit choice. The safest behavior: explicit choice wins; system preference only applies before the first choice is made.\n\nAccessibility: a bare checkbox with a label is fine, but I should make sure the label text is descriptive (“Dark mode” rather than “Theme”) and that focus states are visible in both palettes. The existing form styles use a focus ring token, so reusing that keeps it consistent. Keyboard users can tab to the checkbox and toggle it with space — no custom widget, so no extra ARIA needed.\n\nTesting plan: run the build to make sure the component compiles, then a quick manual check of the three states — no stored value (default light), stored dark (renders dark on load), and a corrupted stored value (falls back safely). The project has no component tests for this screen yet, so a full test run wouldn't add much value beyond the build; I'll note that adding a test harness is out of scope for this change.\n\nOne more consideration: where the attribute goes. Setting `data-theme` on `document.documentElement` makes the palette available to every CSS variable consumer, including portal-based overlays. A wrapper div would miss anything rendered outside the component tree. The cost is that this component now has a side effect on the global document — acceptable for a settings screen, and worth a comment in the code so future readers understand why it's there.\n\nAlright, the plan is solid: read the settings file, check the stylesheet for existing dark variables, implement the toggle with validated localStorage persistence, apply the theme on the document element, and verify with a build. If the dark palette is missing I'll stop and ask the user before inventing colors.\n\nActually, let me reconsider one assumption. I keep saying the stylesheet already has dark palettes, but I haven't verified that — I'm reasoning from memory of a previous session in this repo. If the variables don't exist, the whole data-theme approach collapses and I'd need to add a palette myself. Rather than risk a wrong guess, the first tool call should read both the settings component and the main stylesheet together. That's one extra read and it settles the question immediately.\n\nThere's also a question of scope I should be honest about: the user asked for a toggle on the settings screen, not a full theming system. The data-theme approach touches global styles but only to the extent of reading variables that should already be there. If the variables turn out to be missing, defining them is still within the spirit of the request — dark mode needs dark colors — but choosing the actual color values is a design decision. In that case I'll define sensible defaults (a neutral dark slate palette matching the existing brand tone) and tell the user exactly what I chose and how to change it. Better to ship something concrete and flag the decision than to block on a question that can be answered with reasonable defaults.\n\nPerformance is a non-issue here: the settings screen is one small component, the toggle is a single state flip, and the localStorage read happens once per mount. No memoization needed, no context refactor, no state library. The only global side effect is the attribute on documentElement, which is cheap and idempotent.\n\nOne last thing — persistence semantics. Writing to localStorage on every toggle is fine (it's synchronous and tiny), but I should keep the read path defensive: parse nothing, just compare the raw string against the two known values. That avoids any JSON parsing edge cases entirely. And if the stored value is anything else, default to light. This matches the existing app behavior where nothing is persisted yet, so there's no migration concern.\n\nFinal review of the steps I'll take: first, read the settings component and the stylesheet to ground the plan in the actual code; second, implement the toggle component with the validated localStorage read, the try/catch write, and the documentElement attribute; third, run the build to verify it compiles; fourth, summarize what I did and flag the two decisions I made on the user's behalf — the fallback behavior when no preference is stored, and the exact dark colors if the palette variables turn out to be missing. The whole change should stay under one screen's worth of code, and I should not touch anything outside the settings screen and the stylesheet. If the stylesheet reveals an existing theming mechanism I didn't know about, I'll adapt the plan to it rather than fight it.",
      text: "I'll add a theme state to the settings screen, persisted to localStorage, and flip a `data-theme` attribute that the stylesheet already has palettes for. Let me look at the current file first.",
      toolCalls: [
        {
          id: "call_1a",
          name: "read_file",
          arguments: { path: "src/app/settings.tsx" },
        },
      ],
    },
    // e3 — tool result
    {
      id: "e3",
      parentId: "e2",
      timestamp: at(1.2),
      kind: "message",
      role: "toolResult",
      toolCallId: "call_1a",
      toolName: "read_file",
      text: 'export default function Settings() {\n  return (\n    <section className="settings">\n      <h2>Settings</h2>\n      <p>Appearance options coming soon.</p>\n    </section>\n  );\n}\n',
    },
    // e4 — assistant edits the file
    {
      id: "e4",
      parentId: "e3", // the tool result feeds the next step (e3 stays on the main branch)
      timestamp: at(2),
      kind: "message",
      role: "assistant",
      model: "anthropic/claude-sonnet-4",
      provider: "anthropic",
      usage: usage(3_100, 420, 0.009),
      stopReason: "tool_use",
      thinking:
        "The settings screen is a stub, so this is straightforward. I'll add a small `useTheme` hook inline in the file: read localStorage on mount, validate the value, toggle a `data-theme` attribute on `document.documentElement`, and default to light when nothing is stored.\n\nThe toggle itself should be a checkbox with a clear label rather than a bare switch — the app uses plain HTML forms elsewhere and importing a component library for one switch isn't worth it.",
      text: "Implementing the toggle now.",
      toolCalls: [
        {
          id: "call_2a",
          name: "edit_file",
          arguments: {
            path: "src/app/settings.tsx",
            replacement:
              "import { useEffect, useState } from 'react';\n\nconst THEMES = ['light', 'dark'] as const;\n\nexport default function Settings() {\n  const [theme, setTheme] = useState<'light' | 'dark'>('light');\n\n  useEffect(() => {\n    const stored = localStorage.getItem('theme');\n    if (stored === 'dark') setTheme('dark');\n    document.documentElement.dataset.theme = theme;\n  }, [theme]);\n\n  return (\n    <section className=\"settings\">\n      <h2>Settings</h2>\n      <label>\n        <input\n          type=\"checkbox\"\n          checked={theme === 'dark'}\n          onChange={(e) => {\n            const next = e.target.checked ? 'dark' : 'light';\n            setTheme(next);\n            localStorage.setItem('theme', next);\n          }}\n        />\n        Dark mode\n      </label>\n    </section>\n  );\n}",
          },
        },
      ],
    },
    // e5 — edit succeeded
    {
      id: "e5",
      parentId: "e4",
      timestamp: at(2.1),
      kind: "message",
      role: "toolResult",
      toolCallId: "call_2a",
      toolName: "edit_file",
      text: "ok — 1 file changed",
    },
    // --- abandoned branch (child of e4): the CSS-file detour, explored and dropped ---
    {
      id: "b1",
      parentId: "e4",
      timestamp: at(2.5),
      kind: "message",
      role: "assistant",
      model: "anthropic/claude-sonnet-4",
      provider: "anthropic",
      usage: usage(2_000, 150, 0.004),
      stopReason: "tool_use",
      thinking:
        "Alternative idea: keep the dark palette in a separate CSS file and swap the stylesheet link. This keeps the main stylesheet untouched... though it means two files to maintain and a flash of light theme while the sheet loads. Trying it to compare.",
      text: "Trying the separate-stylesheet approach to compare.",
      toolCalls: [
        { id: "call_3a", name: "bash", arguments: { command: "npm run build" } },
      ],
    },
    {
      id: "b2",
      parentId: "b1",
      timestamp: at(2.7),
      kind: "message",
      role: "toolResult",
      toolCallId: "call_3a",
      toolName: "bash",
      isError: true,
      exitCode: 1,
      text:
        "> next build\n× Failed to compile\n./src/styles/dark.css:7:5 — Unescaped character in selector: '&'",
    },
    {
      id: "b3",
      parentId: "b2",
      timestamp: at(2.8),
      kind: "message",
      role: "assistant",
      model: "anthropic/claude-sonnet-4",
      provider: "anthropic",
      usage: usage(2_200, 60, 0.002),
      stopReason: "stop",
      thinking:
        "The build failure confirms the variable approach was the right call. Reverting to the plan: toggle + data-theme attribute. No need to fix the CSS file since we're not using it.",
      text: "Build failed on the unescaped selector — dropping this approach and going back to the data-theme plan.",
    },
    // e10 — branch_summary in real pi layout: appended immediately after the
    // abandoned leaf (b3), with parentId/fromId = navigation target (e5),
    // never the abandoned root b1.
    {
      id: "e10",
      parentId: "e5",
      timestamp: at(2.9),
      kind: "branch_summary",
      fromId: "e5",
      summary:
        "An alternate approach (defining the dark palette in a new CSS file and swapping stylesheets) was explored and abandoned: the build failed on an unescaped selector, and the variable-based approach was simpler anyway.",
      usage: usage(2_900, 240, 0.003),
    },
    // e6 — mid-session model switch (continues from the summary on main)
    {
      id: "e6",
      parentId: "e10",
      timestamp: at(3),
      kind: "model_change",
      modelId: "openrouter/deepseek-v4-flash",
      provider: "openrouter",
    },
    // e7 — thinking level change
    {
      id: "e7",
      parentId: "e6",
      timestamp: at(3.1),
      kind: "thinking_level_change",
      thinkingLevel: "medium",
    },
    // e8 — final answer on the fast model
    {
      id: "e8",
      parentId: "e7",
      timestamp: at(4),
      kind: "message",
      role: "assistant",
      model: "openrouter/deepseek-v4-flash",
      provider: "openrouter",
      usage: usage(3_400, 300, 0.002),
      stopReason: "stop",
      thinking:
        "The change is small and self-contained; verifying with a build is enough — a full test run would need a test suite that doesn't exist yet for this screen.",
      text: "Done. The settings screen now has a **Dark mode** checkbox that flips a `data-theme` attribute on the page, and the choice is saved to localStorage so it survives reloads. The dark palette itself comes from the `[data-theme='dark']` variables already in the stylesheet — let me verify with a build.",
    },
    // e9 — the conversation grew long: compaction marker
    {
      id: "e9",
      parentId: "e8",
      timestamp: at(5),
      kind: "compaction",
      tokensBefore: 8_200,
      summary:
        "Earlier context covered the app's styling conventions and a short detour into an alternative CSS-variable approach that was rejected because the build failed. The accepted plan: a useTheme hook with localStorage persistence.",
      usage: usage(6_100, 500, 0.006),
    },
    // session_info — pi writes one on rename; kept off the main branch
    // id is 8-char hex to match pi's generateId shape
    {
      id: "a1b2c3d4",
      parentId: "e9",
      timestamp: at(5.8),
      kind: "session_info",
      name: "Add a dark mode toggle to the settings screen",
    },
    // e11 — milestone label (final entry: the session leaf)
    {
      id: "e11",
      parentId: "e9",
      timestamp: at(6),
      kind: "label",
      label: "dark-mode-v1",
    },
  ];

  const entries = computeTree(E as ParsedEntry[]);

  // stats — mirror parseSession's aggregation
  const models = new Set<string>();
  const providers = new Set<string>();
  let messageCount = 0;
  let toolCallCount = 0;
  let thinkingChars = 0;
  let responseChars = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let cost = 0;
  for (const e of E) {
    if (e.kind === "message" && e.role) messageCount++;
    if (e.role === "assistant") {
      if (e.model) models.add(e.model);
      if (e.provider) providers.add(e.provider);
      if (e.usage) {
        tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
        tokensOut += e.usage.output ?? 0;
        cost += e.usage.cost?.total ?? 0;
      }
      if (e.thinking) thinkingChars += e.thinking.length;
      if (e.text) responseChars += e.text.length;
    }
    if (e.role === "toolResult" && e.usage) {
      tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
      tokensOut += e.usage.output ?? 0;
      cost += e.usage.cost?.total ?? 0;
    }
    if ((e.kind === "compaction" || e.kind === "branch_summary") && e.usage) {
      tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
      tokensOut += e.usage.output ?? 0;
      cost += e.usage.cost?.total ?? 0;
    }
    if (e.toolCalls?.length) toolCallCount += e.toolCalls.length;
    if (e.kind === "model_change" && e.modelId) models.add(e.modelId);
  }

  const first = E[0]?.timestamp ?? T0;
  const last = E[E.length - 1]?.timestamp ?? T0;

  return {
    id: "demo-session",
    relPath: "demo/sample.jsonl",
    filePath: "demo/sample.jsonl (synthetic)",
    cwd: "~/projects/trail-runner",
    createdAt: first,
    updatedAt: last,
    name: "Add a dark mode toggle to the settings screen",
    firstPrompt: E[0].text,
    models: [...models],
    providers: [...providers],
    messageCount,
    assistantCount: E.filter((e) => e.role === "assistant").length,
    toolCallCount,
    thinkingBlocks: E.filter((e) => e.thinking).length,
    thinkingChars,
    responseChars,
    tokensIn,
    tokensOut,
    cost,
    hasBranches: entries.some((e) => !e.onMain),
    signatures: computeFailureSignatures(entries),
    fileSize: 0,
    entries,
  };
}
