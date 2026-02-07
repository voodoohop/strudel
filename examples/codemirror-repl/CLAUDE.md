# Strudel AI Assistant Experiment

## What This Is

An experimental AI-powered live coding assistant for [Strudel](https://strudel.cc/) — a JavaScript implementation of Tidal Cycles for algorithmic music composition in the browser. The AI helps users write, debug, and iterate on musical patterns in real time.

## How to Run

```sh
# From the strudel monorepo root (requires pnpm)
pnpm i
# Then from this directory
cd examples/codemirror-repl
pnpm dev
```

Vite dev server runs on localhost. Audio requires a user click to initialize (browser policy).

## Architecture

**Vanilla JS, no framework.** Vite 6 dev server with `vite-plugin-bundle-audioworklet`.

### Files

| File | Purpose |
|---|---|
| `main.js` | Entry point. Creates `StrudelMirror` editor, loads samples, wires error callbacks to AI assistant |
| `ai-assistant.js` | `createAIAssistant()` — chat UI, non-streaming API calls, auto-apply code, error forwarding |
| `strudel-cheatsheet.js` | Strudel language reference (~325 lines) injected into the LLM system prompt |
| `index.html` | HTML shell with editor, canvas, AI panel markup (textarea for multi-line input) |
| `style.css` | All styling including AI panel (psychedelic Gen-Z theme) |
| `tunes.mjs` | 4 example compositions (blippyRhodes is default) |
| `vite.config.js` | Vite config with path aliases to monorepo `packages/*` + audioworklet plugin |

### Dependencies

All `@strudel/*` packages come from the monorepo via `workspace:*`:
- `@strudel/codemirror` — CodeMirror 6 editor integration (`StrudelMirror` class)
- `@strudel/core` — Pattern engine, `evalScope`
- `@strudel/mini` — Mini-notation parser
- `@strudel/tonal` — Scales, notes, chords
- `@strudel/transpiler` — Code transpilation
- `@strudel/webaudio` — Audio output, synths, audio context
- `@strudel/draw` — Piano roll visualization
- `@strudel/soundfonts` — Soundfont sample loading

### Editor API (`StrudelMirror`)

Key methods used by the AI assistant (defined in `packages/codemirror/codemirror.mjs`):
- `editor.code` — Current editor content (string property)
- `editor.setCode(code)` — Replace entire editor content (creates undo-able CodeMirror transaction)
- `editor.evaluate()` — Eval current code (starts playback)
- `editor.stop()` — Stop playback
- `editor.editor` — Underlying CodeMirror EditorView instance

### AI Flow

1. User sends message (or errors are auto-forwarded after 2s accumulation)
2. Current editor code is appended to the user message in `<context>` tags
3. Request sent to Pollinations.ai API (OpenAI-compatible, non-streaming)
4. Response rendered in chat. Code in `<code>` tags is **auto-applied and evaluated** immediately
5. If the applied code causes errors, they're accumulated for 2s then sent to AI (up to 2 auto-fix rounds)
6. Cmd/Ctrl+Z undoes via CodeMirror history
7. Last 10 messages kept for conversation context
8. System prompt includes the full Strudel cheatsheet + sound availability info

### API Details

- Endpoint: `https://gen.pollinations.ai/v1/chat/completions`
- Model: `openai`
- Auth: Bearer token (hardcoded Pollinations key in `main.js`)
- Non-streaming: single JSON response (no SSE)

### Key Design Decisions

- **Auto-apply**: Code in `<code>` tags is immediately applied to the editor and evaluated. No manual Apply buttons.
- **`<context>` vs `<code>` tags**: User code context uses `<context>` tags. AI code suggestions use `<code>` tags. The extraction regex only matches `<code>`, preventing collisions.
- **Error accumulation**: Errors are deduplicated and accumulated for 2 seconds before being flushed to the AI as a batch. `maxAutoFixes: 2` prevents infinite loops.
- **Logger error capture**: Listens for `strudel.log` custom DOM events to catch runtime errors (e.g. "sound not found").
- **Undo is free**: `setCode()` dispatches via CodeMirror's `dispatch({ changes })`, which integrates with the history extension.
- **Sample loading**: `samples('github:tidalcycles/dirt-samples')` in prebake gives bare drum names (bd, sd, hh, etc.).

## Self-Improving Loop (Claude Code + Chrome)

This project is designed for iterative improvement via Claude Code with browser access.

### Prerequisites

- Claude Code v2.0.73+ (installed: run `claude --version`)
- [Claude in Chrome extension](https://chromewebstore.google.com/detail/claude/fcoeoabgfenejglbffodgkkbkcdhcgfn) v1.0.36+
- Chrome browser
- Dev server running: `pnpm dev` (from this directory)

### Launch

```sh
# Terminal 1: Start dev server
cd examples/codemirror-repl && pnpm dev

# Terminal 2: Start Claude Code with Chrome
claude --chrome
```

Or from inside an existing Claude Code session: `/chrome`

### The Loop

Claude Code + Chrome creates a closed debugging loop:

1. **See** — Navigate to `localhost:5173`, observe the UI, read console errors
2. **Understand** — Cross-reference with the codebase (`ai-assistant.js`, `main.js`, etc.)
3. **Fix** — Edit the source files directly
4. **Verify** — Refresh the browser, re-test, check console again
5. **Repeat** — If issues remain, go back to step 1

### Example Prompts for the Loop

```
Open localhost:5173. The AI assistant panel should be open by default.
Send a message asking for a drum pattern. Verify:
- The streaming response renders correctly
- A code block appears with Apply and Apply & Run buttons
- Clicking Apply & Run puts the code in the editor and starts playback
- No console errors appear
If anything fails, fix the code and verify again.
```

```
Open localhost:5173. Check the browser console for any errors on page load.
If there are errors, trace them to the source and fix them.
Then test the AI assistant end-to-end.
```

```
Open localhost:5173. Test error forwarding:
1. Type broken code in the editor and evaluate it
2. Verify the error appears in the AI chat panel
3. Verify the AI responds with a fix
4. Verify the Apply button works
Fix any issues you find in the loop.
```

### Tips

- Claude can read **console.log output**, **DOM state**, and **network errors** directly from Chrome
- Vite hot-reloads on file save — Claude's edits take effect immediately without manual refresh
- The AI panel opens by default (`openPanel()` called at module init)
- Use `/chrome` to toggle browser access on/off within a session
- For fully autonomous mode: `claude --chrome --dangerously-skip-permissions` (use with caution)

## Remaining Improvement Ideas

- **Keyboard shortcut**: Toggle AI panel with a hotkey
- **Resizable panel**: Let users drag to resize the AI panel width
- **Markdown rendering**: Properly render markdown in chat messages (currently just newline→br and backtick→code)
- **Conversation persistence**: Save/restore chat history in localStorage
- **API key configuration**: Let users bring their own API key / switch providers

## Code Style

- Vanilla JS with ES modules
- Functional with closures (`createAIAssistant` returns a public API object)
- DOM manipulation via `document.getElementById` / `createElement`
- No build-time transpilation beyond Vite
- CSS uses custom properties, keyframe animations, Google Fonts import
