# The Acai skill

Teaches a coding agent to make sound effects, music and synthetic voices with the `acai` command from
[`packages/acai`](../packages/acai). It is Markdown only and holds no engine code. The engine does not need it.

- `skills/acai-audio/` is the skill. Edit it here; the Claude and Codex versions are built from it.
- `corepack pnpm check:skill` lints every example in it, and checks the recipe names, links and version.
- `skillz build --config skillz.yaml --output .skillz/build` builds both versions, from the repository root.

MIT licensed.

## Install

The [main README](../README.md#set-it-up-with-your-agent) has a prompt that does it. To install from a local build:

First the engine, from the repository root:

```sh
corepack pnpm install && corepack pnpm --filter acai-audio build
(cd packages/acai && corepack pnpm pack)
npm install -g ./packages/acai/acai-audio-0.6.0.tgz
```

Then the skill, for either agent:

```sh
claude plugin marketplace add ./.skillz/build && claude plugin install acai@acai-skillz
codex plugin marketplace add ./.skillz/build && codex plugin add acai@acai-skillz
```

## In Codex

- Start the request with `$acai-audio`. Without it, Codex often picks OpenAI's own Sound generator.
- Tested on 2026-12-24 with codex-cli 0.179.0: effects and voices work. Asked for an original piece of music, Codex
  says it cannot compose music in code, and offers Sound instead. Use Claude for that.
