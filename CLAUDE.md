# CLAUDE.md

Guidance for Claude Code (and other agents) working in this repository.

## What this is

**AppForge** is a zero-backend, browser-based app generator (in the spirit of Google
AI Studio). The user describes what they want in plain English, picks an LLM provider +
model, pastes their own API key, and AppForge generates a **complete, buildable project**
that streams live into the UI and can be downloaded as a ZIP or pushed to GitHub.

Three target platforms are supported:

- **Android** — Kotlin + Jetpack Compose + Material 3, Gradle Kotlin DSL (Android Studio)
- **iOS** — SwiftUI + an XcodeGen `project.yml` (Xcode)
- **Chrome Extension** — Manifest V3, service worker + popup/options/content scripts
  (`chrome://extensions` → Load unpacked)

There is **no build step, no framework, no package manager, no backend**. It is plain
static HTML/CSS/vanilla JS loaded via `<script>` tags. All LLM and GitHub calls go
directly from the browser to the provider/GitHub APIs; keys live only in `localStorage`.

## Running it

It's a static site — serve the folder and open it:

```bash
python3 -m http.server 8080   # then open http://localhost:8080
```

There are no tests, no linter, and no build/CI. "Verifying" a change means loading the
page in a browser and exercising the flow. For JS syntax sanity you can run
`node --check js/<file>.js` (note `app.js` is an IIFE, so this checks syntax only).

## Architecture & file map

Everything is wired together by `<script>` tags at the bottom of `index.html`, in
dependency order. Globals are shared across files (no modules / no bundler).

| File | Role |
|---|---|
| `index.html` | Single-page UI: chat panel, file tree, code viewer, Settings & Deploy modals. Loads JSZip + highlight.js from CDN. |
| `css/styles.css` | All styling (dark theme, CSS custom properties under `:root`). |
| `js/prompts.js` | Per-platform **system prompts** + `getSystemPrompt(platform)`. Defines the `===FILE:===` output contract the model must follow. |
| `js/parser.js` | `parseGeneratedOutput(text)` — incrementally parses the streamed `===FILE:===` / `===ENDFILE===` / `===DELETE:===` blocks into `{ files, deletions, notes }`. Safe to call repeatedly on a growing buffer (unterminated block ⇒ `partial: true`). `sanitizePath` blocks path traversal. |
| `js/providers.js` | `PROVIDERS` map (anthropic / openai / gemini). Each exposes `stream({apiKey, model, system, messages, signal, onText})`. Shared `readSSE` + `apiError` helpers. |
| `js/github.js` | `deployToGitHub(...)` — creates/updates a repo and pushes every file via the GitHub Contents REST API. |
| `js/app.js` | The app: `state`, settings persistence, the chat/streaming loop, live file tree, code viewer, ZIP export, deploy modal wiring. All inside one IIFE. |
| `docs/architecture.md` | Diagram/notes of the browser → provider/GitHub data flow. |

### Data flow (one generation turn)

1. `app.js handleSend()` pushes the user prompt onto `state.history` and calls
   `provider.stream(...)` with `getSystemPrompt(state.platform)`.
2. Text deltas accumulate into `raw`; throttled re-renders call
   `parseGeneratedOutput(raw)` to live-update the chat notes and file tree.
3. On completion the full assistant turn is appended to `state.history`, parsed once
   more, and merged into `state.project` (`path -> content`) via `applyToProject`.
4. Download (JSZip) and Deploy (GitHub Contents API) operate on `state.project`.

The **entire chat history** (including all previously generated file blocks) is resent on
every turn, so the model has full context for follow-up edits.

## The output contract (important)

The model is instructed (in `js/prompts.js`) to emit files as:

```
===FILE: relative/path===
<complete file contents>
===ENDFILE===
===DELETE: relative/path===   (to remove a file on a follow-up)
```

Marker lines must be alone on their own line, files must be complete (no `...`
placeholders, no markdown fences), and follow-ups emit **only** changed/new/deleted
files. Prose outside file blocks becomes the chat message. `parser.js` and the system
prompts are two halves of this contract — **change them together.**

## How to extend

### Add a target platform
1. Add a `<PLATFORM>_SYSTEM_PROMPT` constant in `js/prompts.js`, reusing
   `OUTPUT_FORMAT_RULES`, and register it in the `SYSTEM_PROMPTS` map.
2. Add an `<option value="...">` to `#platformSelect` in `index.html`.
3. In `js/app.js`, extend `pickDefaultFile()` (which entry file to auto-open),
   `guessProjectName()` (derive the ZIP/repo name), and the `languageClass()` extension
   map (syntax highlighting) as needed.
4. Document it in `README.md` (Features, "Pick a target platform", and the building
   instructions section).

### Add an LLM provider
Add an entry to `PROVIDERS` in `js/providers.js` with `label`, `keyHint`, `models`,
`defaultModel`, and an `async stream(...)` that calls `onText` per delta. Add the
provider to the `#providerSelect` options and the `defaultSettings.apiKeys` object.

## Conventions

- **Vanilla JS only** — no frameworks, no build tooling, no new runtime dependencies.
  New third-party libs would be CDN `<script>` tags; avoid unless clearly justified.
- Match the existing style: small focused functions, `els.<id>` element refs,
  the `$ = (id) => document.getElementById(id)` helper, and explanatory comments where
  intent isn't obvious.
- Keep everything **client-side**. Never introduce a server, proxy, or anything that
  would see the user's API keys.

## LLM / model notes

When editing model lists or the Anthropic adapter in `js/providers.js`, keep model IDs
current and exact (e.g. `claude-opus-4-8`, `claude-fable-5`). The Anthropic adapter uses
the official browser-access header (`anthropic-dangerous-direct-browser-access: true`),
`anthropic-version: 2023-06-01`, streaming, and gates `thinking: {type: "adaptive"}` by
model ID (only models that support it). Do not add `budget_tokens` for Opus 4.6+/Fable 5
(it 400s — adaptive thinking only).

## Security notes

- API keys and the GitHub PAT are stored in `localStorage` and sent directly from the
  browser to the relevant API. Do not log them or route them anywhere else.
- Generated code is untrusted LLM output — `parser.js` sanitizes file paths; keep that
  guard intact when touching the parser.
