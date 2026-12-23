import type { Stereo } from './audio'

export interface RenderContext { seed: number }

/** Something that can be placed on a timeline. Its length is known before it is rendered. */
export interface Sound {
  readonly kind: 'sound'
  readonly name: string
  /** Seconds, including the tail. */
  readonly duration: number
  /** dB added to the automatic balance: negative for sounds that should sit back. */
  readonly trim?: number
  render(ctx: RenderContext): Stereo & { nonFinite?: number }
}

export const isSound = (v: unknown): v is Sound => typeof v === 'object' && v !== null && (v as Sound).kind === 'sound'
