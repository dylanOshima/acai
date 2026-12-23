import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collectFindingsAsync, finding, report, setSourceMark, sourcePlace, type Finding } from './findings'
import { lintAudio } from './lint'
import { render, type Rendered } from './render'
import type { Score } from './score'

const QUERY = 'acai-load'
let hooked = false
let loads = 0

/** Sound files import `acai-audio` without installing it, and run as TypeScript modules wherever they are. */
const installHooks = (): void => {
  if (hooked) return
  hooked = true
  const engine = new URL('./index.js', import.meta.url).href
  registerHooks({
    resolve(specifier, context, next) {
      const mark = context.parentURL?.match(new RegExp(`\\?${QUERY}=\\d+$`))?.[0]
      if (mark === undefined) return next(specifier, context)
      if (specifier === 'acai-audio' || specifier === 'acai') return { url: engine, shortCircuit: true }
      const found = next(specifier, context)
      // Helpers reload together with the file that imports them.
      return found.url.startsWith('file:') && !found.url.includes('/node_modules/') ? { ...found, url: found.url + mark } : found
    },
    load(url, context, next) {
      return /\.ts\?/.test(url) && url.includes(`?${QUERY}=`) ? next(url, { ...context, format: 'module-typescript' }) : next(url, context)
    },
  })
}

/** Replace sources of randomness and time, so that using one is reported at its line. */
const trapNondeterminism = (): (() => void) => {
  const real = { random: Math.random, Date: globalThis.Date, now: performance.now, fetch: globalThis.fetch }
  const caught = (name: string, fix: string): boolean => {
    if (sourcePlace() === undefined) return false
    report('code/nondeterministic', `${name} makes every render different.`, fix)
    return true
  }
  const seedFix = 'Remove it. Recipes already vary with the seed option.'
  const timeFix = 'Remove it. Use fixed times in seconds.'
  Math.random = () => (caught('Math.random()', seedFix) ? 0.5 : real.random())
  performance.now = () => (caught('performance.now()', timeFix) ? 0 : real.now.call(performance))
  globalThis.fetch = (...args) => (caught('fetch()', 'Remove it. Sound files cannot use the network.') ? Promise.resolve(new Response('')) : real.fetch(...args))
  const now = () => (caught('Date.now()', timeFix) ? 0 : real.Date.now())
  globalThis.Date = new Proxy(real.Date, {
    get: (target, key) => (key === 'now' ? now : Reflect.get(target, key) as unknown),
    construct: (target, args) => (args.length === 0 && caught('new Date()', timeFix) ? new target(0) : Reflect.construct(target, args) as Date),
    apply: (target) => (caught('Date()', timeFix) ? new target(0).toString() : target()),
  })
  return () => {
    Math.random = real.random
    performance.now = real.now
    globalThis.fetch = real.fetch
    globalThis.Date = real.Date
  }
}

export interface Loaded { score: Score | null; findings: Finding[] }

const loadNow = async (path: string): Promise<Loaded> => {
  const file = resolve(path)
  const findings: Finding[] = []
  const failed = (message: string, fix: string, line?: number) => {
    findings.push(finding('code/load-failed', message, fix, { file, ...(line === undefined ? {} : { line }) }))
    return { score: null, findings }
  }
  if (!existsSync(file)) return failed(`There is no file at ${path}.`, 'Check the path, or create one with: acai init <name>.')

  installHooks()
  const mark = `?${QUERY}=${++loads}`
  setSourceMark(mark)
  const restore = trapNondeterminism()
  try {
    const loaded = await collectFindingsAsync(findings, () => import(/* @vite-ignore */ pathToFileURL(file).href + mark) as Promise<{ default?: unknown }>)
    const score = loaded.default as Score | undefined
    if (typeof score !== 'object' || score === null || score.kind !== 'score') {
      return failed('The file does not export a score.', 'Write: export default sfx({ seed: 1 }, (s) => { ... }), or use track or voice.')
    }
    for (const f of findings) f.file ??= file
    return { score, findings: findings.filter((f) => !score.allow.includes(f.code)) }
  } catch (e) {
    const error = e instanceof Error ? e : new Error(String(e))
    const stack = error.stack ?? ''
    const place = sourcePlace(stack)
    const line = place?.line ?? Number(stack.split('\n').find((l) => l.includes(file))?.match(/:(\d+)/)?.[1] ?? NaN)
    const message = error.message.replaceAll(mark, '')
    const fix = /does not provide an export/.test(message) ? 'Run "acai list" for what can be imported.' : 'Correct the code at this line.'
    return failed(message, fix, Number.isNaN(line) ? undefined : line)
  } finally {
    restore()
    setSourceMark(null)
  }
}

let queue: Promise<unknown> = Promise.resolve()
/** Run a sound file and collect its score and every problem in its source. The file is code: only load files you trust. */
export const loadScore = (path: string): Promise<Loaded> => {
  const result = queue.then(() => loadNow(path)) // one at a time: loading swaps globals
  queue = result.catch(() => undefined)
  return result
}

export interface Checked extends Loaded { rendered: Rendered | null }

/** Load a sound file, render it if its source has no errors, and lint both. */
export const checkFile = async (path: string): Promise<Checked> => {
  const { score, findings } = await loadScore(path)
  if (score === null || findings.some((f) => f.severity === 'error')) return { score, findings, rendered: null }
  const rendered = render(score)
  const heard = lintAudio(rendered).map((f) => ({ file: resolve(path), ...f }))
  return { score, findings: [...findings, ...heard], rendered }
}
