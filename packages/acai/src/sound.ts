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
  /** In a track, sounds of one group cut each other off, as a closing hi-hat does. */
  readonly chokes?: string
  /** In a track, how much goes to the room, 0 to 1. Default 0.5. */
  readonly room?: number
  render(ctx: RenderContext): Stereo & { nonFinite?: number; /** A voice whose source had nothing high enough to shape. */ dull?: boolean }
}

export const isSound = (v: unknown): v is Sound => typeof v === 'object' && v !== null && (v as Sound).kind === 'sound'
