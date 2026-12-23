import { RULES, type RuleCode, type Severity } from './rules'

export interface Finding {
  code: RuleCode
  severity: Severity
  /** What is wrong, in plain language. */
  message: string
  /** What to change. */
  fix: string
  file?: string
  line?: number
  layer?: string
  /** Seconds from the start. */
  time?: number
}

export class AcaiError extends Error {
  constructor(readonly finding: Finding) {
    super(`${finding.code}: ${finding.message} ${finding.fix}`)
    this.name = 'AcaiError'
  }
}

let collector: Finding[] | null = null
let sourceUrl: string | null = null

/** While loading a sound file, its URL: findings then carry the line that caused them. */
export const setSourceUrl = (url: string | null): void => { sourceUrl = url }

/** Line of the innermost stack frame inside the sound file, if there is one. */
export const sourceLine = (stack = new Error().stack ?? ''): number | undefined => {
  if (sourceUrl === null) return undefined
  const frame = stack.split('\n').find((l) => l.includes(sourceUrl!))
  const m = frame?.slice(frame.indexOf(sourceUrl) + sourceUrl.length).match(/:(\d+)/)
  return m ? Number(m[1]) : undefined
}

export const finding = (code: RuleCode, message: string, fix: string, where: Partial<Finding> = {}): Finding =>
  ({ code, severity: RULES[code][0], message, fix, ...where })

/** Record a problem. With no collector active (plain library use) errors throw instead. */
export const report = (code: RuleCode, message: string, fix: string, where: Partial<Finding> = {}): void => {
  const line = sourceLine()
  const f = finding(code, message, fix, { ...(line === undefined ? {} : { line }), ...where })
  if (collector !== null) collector.push(f)
  else if (f.severity === 'error') throw new AcaiError(f)
}

/** Run `fn`, gathering every reported problem instead of stopping at the first. */
export const collectFindings = <T>(fn: () => T): { value: T; findings: Finding[] } => {
  const outer = collector
  const findings: Finding[] = (collector = [])
  try {
    return { value: fn(), findings }
  } finally {
    collector = outer
  }
}

/** The same, for code that awaits. Loads must not overlap; loadScore queues them. */
export const collectFindingsAsync = async <T>(findings: Finding[], fn: () => Promise<T>): Promise<T> => {
  const outer = collector
  collector = findings
  try {
    return await fn()
  } finally {
    collector = outer
  }
}
