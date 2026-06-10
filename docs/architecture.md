# AppForge architecture

AppForge is fully client-side. The browser talks directly to the LLM provider
and to GitHub — no AppForge server exists, so keys never leave your machine
except to reach the provider you configured.

```
┌──────────────────────────────────────────────────────────────┐
│                        Browser (static app)                  │
│                                                              │
│  Chat UI ──► providers.js ──► Anthropic /v1/messages (SSE)   │
│                  │        ──► OpenAI /v1/chat/completions    │
│                  │        ──► Gemini :streamGenerateContent  │
│                  ▼                                           │
│             parser.js  (===FILE: ...=== blocks)              │
│                  │                                           │
│                  ▼                                           │
│           project state (path → content)                     │
│            │                    │                            │
│            ▼                    ▼                            │
│   JSZip → download.zip   github.js → GitHub Contents API     │
│   (Android Studio /      (create repo + push files)          │
│    Xcode import)                                             │
└──────────────────────────────────────────────────────────────┘
```

## Generation protocol

The system prompt (per platform, see `js/prompts.js`) instructs the model to
emit projects in a delimiter format that is trivial to parse incrementally
while streaming:

```
===FILE: app/src/main/java/com/example/MainActivity.kt===
package com.example
...full file contents...
===ENDFILE===
===DELETE: app/src/main/java/com/example/OldScreen.kt===
Plain text outside blocks is shown in the chat as the model's summary.
```

On follow-up turns the model emits only changed/new files and deletions;
`app.js` merges them into the in-memory project. The whole conversation
(including prior raw outputs) is resent each turn so the model always sees the
current project.

## Why the Contents API for deploy

The Git Data API (blobs → tree → commit → ref) is fewer requests for large
pushes, but it needs special-casing for empty repositories. The Contents API
works uniformly for the first commit and for updates, at the cost of one
PUT per file — fine for the ~20–40 files of a generated starter project.
