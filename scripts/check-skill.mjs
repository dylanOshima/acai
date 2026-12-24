// Checks the skill against the engine it teaches: every example lints clean, every recipe it names exists,
// and the version it asks for is not newer than the one here. Run after building the engine.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const folder = join(root, 'skill/skills/acai-audio')
const cli = (...a) => spawnSync(process.execPath, [join(root, 'packages/acai/dist/cli.js'), ...a], { encoding: 'utf8' })
const recipes = JSON.parse(cli('list', '--json').stdout)
const names = new Set(recipes.map((r) => r.name))
const groups = new Set(recipes.map((r) => r.name.split('.')[0]))
const problems = []
const temp = mkdtempSync(join(tmpdir(), 'acai-skill-'))
let examples = 0

const pages = ['SKILL.md', ...readdirSync(join(folder, 'references')).map((f) => `references/${f}`)]
for (const page of pages) {
  const text = readFileSync(join(folder, page), 'utf8')
  for (const [, code] of text.matchAll(/```ts\n([\s\S]*?)```/g)) {
    const file = join(temp, `${++examples}.acai.ts`)
    writeFileSync(file, code)
    const r = cli('lint', file, '--json')
    if (r.stdout.trim() !== '[]') problems.push(`${page}, example ${examples}: ${r.stdout}${r.stderr}`)
  }
  for (const [name, group] of text.matchAll(/\b([a-z]+)\.[a-zA-Z]+\b/g)) {
    if (groups.has(group) && !names.has(name) && !/\.(wav|acai|mp3|mp4|md)$/.test(name)) problems.push(`${page}: there is no recipe ${name}`)
  }
  for (const [, link] of text.matchAll(/\]\(([^)#:]+)\)/g)) {
    if (!existsSync(join(folder, dirname(page), link))) problems.push(`${page}: broken link ${link}`)
  }
}

const parts = (v) => v.split('.').map(Number)
const wanted = readFileSync(join(folder, 'SKILL.md'), 'utf8').match(/needs (\d+\.\d+\.\d+)/)?.[1]
const have = cli('--version').stdout.trim()
if (wanted === undefined) problems.push('SKILL.md does not name a version.')
else {
  const [w, h] = [parts(wanted), parts(have)]
  const i = w.findIndex((n, k) => n !== h[k])
  if (i >= 0 && w[i] > h[i]) problems.push(`SKILL.md needs ${wanted}, and the engine is ${have}.`)
}

for (const p of problems) console.error(p)
console.log(`${pages.length} pages, ${examples} examples, ${problems.length} problems`)
process.exitCode = problems.length === 0 ? 0 : 1
