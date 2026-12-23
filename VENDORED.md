# Vendored code

`packages/dsp` and `packages/pattern` come from [rondocode](https://github.com/vijaypemmaraju/rondocode)
(MIT, © 2026 Vijay Pemmaraju), directories `packages/engine` and `packages/pattern` at commit
`17afe8c` of the owner's fork. Each keeps its licence file and tests.

Local changes:

- `package.json` and `tsconfig.json` renamed and pointed at this workspace.
- dsp: removed `src/realtime.ts`, `src/protocol.ts`, `scripts/`, the `mic()` builder method, and the
  tests that need them (`realtime`, `probe`, and one block each in `rate-44100`, `tempo-sync` and
  `wavetable`).
- dsp: `renderOffline` also returns `nonFinite`, the count of NaN or infinite samples it zeroed.
