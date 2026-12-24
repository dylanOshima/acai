// Builds dist/: one engine module, the CLI, and type declarations.
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { build } from 'rolldown'

process.chdir(import.meta.dirname)
rmSync('dist', { recursive: true, force: true })
await build({
  input: { index: 'src/index.ts', cli: 'src/cli.ts' },
  platform: 'node',
  logLevel: 'warn',
  output: { dir: 'dist', format: 'esm', entryFileNames: '[name].js', chunkFileNames: '[name].js' },
})
chmodSync('dist/cli.js', 0o755)
copyFileSync('src/voice/cmudict.txt.gz', 'dist/cmudict.txt.gz')
mkdirSync('dist/templates')
copyFileSync('../../examples/hype.acai.ts', 'dist/templates/hype.acai.ts')
execFileSync('node_modules/.bin/tsc', ['-p', 'tsconfig.build.json'], { stdio: 'inherit' })
