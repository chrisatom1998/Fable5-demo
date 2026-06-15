# AppForge — AI App Generator for Android, iOS, and Chrome Extensions

AppForge is a browser-based app generator in the spirit of Google AI Studio: describe the app you want in plain English, pick your favorite LLM, paste your API key, and it generates a **complete, buildable project** — an Android app, an iOS app, or a **Chrome extension** — that you can download as a ZIP or push straight to GitHub.

Everything runs client-side — there is no backend. Your API keys live in your browser's localStorage and requests go directly from your browser to the LLM provider and to GitHub.

![Architecture: browser → LLM provider API / GitHub API](docs/architecture.md)

## Features

- **Bring your own LLM** — Anthropic Claude (Opus 4.8, Fable 5, Sonnet 4.6, Haiku 4.5), OpenAI (GPT‑5.x, GPT‑4.x), or Google Gemini (2.5 Pro/Flash), plus a custom model‑ID field for anything newer. Responses stream live into the UI.
- **Full project generation** — Android projects use Kotlin + Jetpack Compose + Material 3 with Gradle Kotlin DSL and a version catalog, ready to open in **Android Studio**. iOS projects use SwiftUI with an XcodeGen `project.yml`, ready for **Xcode**. Chrome extensions are **Manifest V3** with a service worker, popup/options pages, and content scripts as needed — ready to **Load unpacked** in `chrome://extensions`.
- **Iterative refinement** — keep chatting to change the app; the model emits only the new/changed files and they're merged into the project, with deletions handled too.
- **Live workspace** — file tree and syntax-highlighted code viewer update in real time while the model streams.
- **Export anywhere**
  - **Download ZIP** — unzip and open in Android Studio / Xcode.
  - **Deploy to GitHub** — creates the repository (or updates an existing one) under your account using a personal access token, file by file via the GitHub REST API.

## Getting started

1. Serve the folder with any static file server (opening `index.html` directly also works in most browsers, but a server is more reliable):

   ```bash
   cd Fable5-demo
   python3 -m http.server 8080
   # then open http://localhost:8080
   ```

2. Click **⚙ Settings** and configure:
   - **Provider + model** — e.g. Anthropic with `claude-opus-4-8` (the default and recommended model for code generation).
   - **API key** for that provider:
     - Anthropic: [console.anthropic.com](https://console.anthropic.com) (browser calls use Anthropic's official CORS support)
     - OpenAI: [platform.openai.com](https://platform.openai.com)
     - Gemini: [aistudio.google.com](https://aistudio.google.com)
   - **GitHub token** (optional, only needed for Deploy): a fine-grained or classic PAT that can create repositories and write contents.

3. Pick a target platform (**Android**, **iOS**, or **Chrome Extension**), describe what you want, and hit **Generate** (or Ctrl/Cmd+Enter).

4. Iterate ("add dark mode", "persist tasks with Room", "add an options page", …), then **Download ZIP** or **Deploy to GitHub**.

## Building the generated apps

**Android:** unzip (or clone the deployed repo) and open the folder in Android Studio. The project includes `gradle/wrapper/gradle-wrapper.properties`; Android Studio restores the wrapper and syncs automatically. Then just Run ▶.

**iOS:** install [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`), run `xcodegen generate` in the project folder, and open the generated `.xcodeproj` in Xcode. Alternatively, create a fresh SwiftUI app project in Xcode and drag in the `Sources/` files. Each generated project's README repeats these steps.

**Chrome extension:** unzip (or clone the deployed repo), open `chrome://extensions`, toggle on **Developer mode**, click **Load unpacked**, and select the project folder (the one containing `manifest.json`). After editing files, hit the reload ↻ button on the extension card. Each generated extension's README repeats these steps.

## How it works

| Piece | File | What it does |
|---|---|---|
| Provider adapters | `js/providers.js` | Streaming SSE clients for the Anthropic Messages API (direct browser access), OpenAI Chat Completions, and Gemini `streamGenerateContent` |
| System prompts | `js/prompts.js` | Instruct the model to emit complete projects as `===FILE: path=== … ===ENDFILE===` blocks (plus `===DELETE:` for removals on follow-ups) |
| Parser | `js/parser.js` | Incrementally parses the streamed output into files, deletions, and chat notes — partial files render live |
| App shell | `js/app.js` | Chat history, project state, file tree, code viewer, ZIP export (JSZip) |
| GitHub deploy | `js/github.js` | Creates/updates the repo and pushes every file via the GitHub Contents API |

The full chat history (including previous generated files) is sent on each turn, so the model has complete context when you ask for changes.

## Security notes

- API keys and the GitHub token are stored in `localStorage` on your machine only. Don't use this on a shared computer.
- Calling provider APIs from a browser exposes the key to anyone who can open your browser's dev tools — use scoped/limited keys where the provider supports them.
- Generated code is LLM output: review it before shipping.
