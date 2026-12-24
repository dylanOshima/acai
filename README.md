# Açaí

Açaí is a sound-as-code engine: write a short TypeScript file, render it to WAV. It makes sound
effects today; layered music and synthetic voices are next. The design is in
[docs/mvp/specs/2026-12-23-sound-as-code-design.md](docs/mvp/specs/2026-12-23-sound-as-code-design.md).

- [`packages/acai`](packages/acai/README.md): the engine and the `acai` command.
- [`examples`](examples): sound files to start from.
- [`apps/groovebox`](apps/groovebox/README.md): the MPK Mini Plus groovebox and music-theory lessons.

```sh
corepack pnpm install
corepack pnpm --filter acai-audio build
node packages/acai/dist/cli.js render examples/typing-then-ding.acai.ts
corepack pnpm groovebox   # start the groovebox
corepack pnpm test        # test every package
corepack pnpm typecheck
```

## The agent skill

`skill/` teaches Claude and Codex to use the engine. See [skill/README.md](skill/README.md) to build and install it.
