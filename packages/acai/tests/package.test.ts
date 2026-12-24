import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '..')
const walk = (d: string): string[] => readdirSync(d).filter((n) => n !== 'node_modules' && n !== 'dist').flatMap((n) => {
  const p = join(d, n)
  return statSync(p).isDirectory() ? walk(p) : [p]
})

describe('the engine stands alone', () => {
  it('never refers to the agent skill', () => {
    const word = new RegExp(['sk', 'ill'].join(''), 'i')
    expect(walk(resolve(root, 'src')).filter((f) => word.test(readFileSync(f, 'utf8')))).toEqual([])
  })
  it('installs from a tarball into an empty folder and works there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'acai-pack-'))
    execFileSync('npm', ['pack', '--pack-destination', dir], { cwd: root, stdio: 'pipe' })
    const tgz = readdirSync(dir).find((f) => f.endsWith('.tgz'))!
    writeFileSync(join(dir, 'package.json'), '{"name":"empty"}')
    execFileSync('npm', ['install', '--offline', '--no-audit', '--no-fund', `./${tgz}`], { cwd: dir, stdio: 'pipe' })
    const bin = join(dir, 'node_modules/.bin/acai')
    const run = (...a: string[]) => spawnSync(bin, a, { cwd: dir, encoding: 'utf8' })
    expect(run('init', 'hello').status).toBe(0)
    expect(run('render', 'hello.acai.ts').stderr).toBe('')
    expect(existsSync(join(dir, 'hello.wav'))).toBe(true)
    const types = readFileSync(join(dir, 'node_modules/acai-audio/dist/types/src/index.d.ts'), 'utf8')
    expect(types).toContain('sfx')
    expect(readFileSync(join(dir, 'node_modules/acai-audio/THIRD-PARTY.md'), 'utf8')).toContain('CMU Pronouncing Dictionary')
  })
  it('type checks a sound file against the installed types', () => {
    const dir = mkdtempSync(join(tmpdir(), 'acai-types-'))
    const body = (o: string) => `import { sfx, bell } from 'acai-audio'\nexport default sfx({}, (s) => { s.at(0, bell.ding(${o})) })\n`
    writeFileSync(join(dir, 'a.ts'), body('{ brightness: 1 }'))
    writeFileSync(join(dir, 'b.ts'), body('{ brightnes: 1 }'))
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { noEmit: true, strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', types: [], paths: { 'acai-audio': [join(root, 'dist/types/src/index.d.ts')] } } }))
    const r = spawnSync(join(root, 'node_modules/.bin/tsc'), ['-p', dir], { encoding: 'utf8' })
    expect(r.stdout).toContain('b.ts')
    expect(r.stdout).not.toContain('a.ts')
  })
})

describe('examples', () => {
  const examples = resolve(root, '../../examples')
  it.each(readdirSync(examples).filter((f) => f.endsWith('.acai.ts')))('%s has no findings', (f) => {
    const r = spawnSync(process.execPath, [join(root, 'dist/cli.js'), 'lint', join(examples, f), '--json'], { encoding: 'utf8' })
    expect(JSON.parse(r.stdout)).toEqual([])
  })
})
