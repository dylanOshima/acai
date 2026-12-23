import { fileURLToPath } from 'node:url'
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
let sourceMark: string | null = null

/** While loading a sound file: the text that marks its modules in a stack trace. */
export const setSourceMark = (mark: string | null): void => { sourceMark = mark }

export interface SourcePlace { file: string; line: number }

/** The innermost line of the sound file (or a helper it imports) in a stack trace. */
export const sourcePlace = (stack = new Error().stack ?? ''): SourcePlace | undefined => {
  if (sourceMark === null) return undefined
  for (const text of stack.split('\n')) {
    const at = text.indexOf(sourceMark)
    const url = text.slice(0, Math.max(0, at)).match(/file:\/\/\S*$/)?.[0]
    const line = text.slice(at + sourceMark.length).match(/^:(\d+)/)?.[1]
    if (url !== undefined && line !== undefined) return { file: fileURLToPath(url), line: Number(line) }
  }
  return undefined
}

export const finding = (code: RuleCode, message: string, fix: string, where: Partial<Finding> = {}): Finding =>
  ({ code, severity: RULES[code][0], message, fix, ...where })

/** Record a problem. With no collector active (plain library use) errors throw instead. */
export const report = (code: RuleCode, message: string, fix: string, where: Partial<Finding> = {}): void => {
  const f = finding(code, message, fix, { ...sourcePlace(), ...where })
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

/** The same, for code that awaits. Calls must not overlap. */
export const collectFindingsAsync = async <T>(findings: Finding[], fn: () => Promise<T>): Promise<T> => {
  const outer = collector
  collector = findings
  try {
    return await fn()
  } finally {
    collector = outer
  }
}
