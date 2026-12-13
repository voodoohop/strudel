# Strudel AI REPL

A Strudel editor with an AI chat: describe the music you want, and the model writes Strudel code that is applied and played. Visitors connect their own Pollinations account with the `<polli-connect>` button, so the site ships no API key. Live at https://strudel-ai-repl.pollinations.app.

## Build

From the monorepo root:

```sh
pnpm i
pnpm run jsdoc-json                  # creates doc.json, which @strudel/codemirror needs
pnpm --filter @strudel/codemirror --filter @strudel/draw --filter @strudel/soundfonts run build
cd examples/codemirror-repl
VITE_POLLI_APP_KEY=pk_... pnpm build # or pnpm dev
```

`VITE_POLLI_APP_KEY` is the Pollinations App Key (publishable, `pk_`) whose redirect URI is the site URL. Without it, the consent screen shows the hostname instead of the app name.

## Deploy

```sh
polli sites deploy dist --name strudel-ai-repl
```
