// Types for the v2 screen (spec §3 "Screen"). Display data in, user intents out.
import type { PadControl, View } from '../model';
import type { SessionState } from '../session/session';
import type { Lesson } from '../lesson/types';
import type { LessonState } from '../lesson/runtime';
import type { WidgetSpec } from '../widgets/registry';
import type { MpkMapModel } from './mpk-map';

export type Caps = { has(id: string): boolean };
export type InputSource = 'mpk' | 'screen';

export type LearnLessonState = 'available' | 'done' | 'locked' | 'error';
/** `resume`: a paused lesson's saved step index and its step count. */
export type LearnLesson = {
  id: string;
  title: string;
  state: LearnLessonState;
  error?: string;
  resume?: { step: number; total: number };
};
export type LearnUnit = { id: string; title: string; stage: string; comingSoon: boolean; lessons: LearnLesson[] };

/** A knob the current step assigns, with its live value ("K6 DECAY 0.05 s" on the card). */
export type KnobValue = { knob: number; label: string; text: string };
export type LessonView = { lesson: Lesson; state: LessonState; canAdvance: boolean; knobValues?: KnobValue[] };

export type ScreenModel = {
  session: SessionState;
  source: InputSource;
  /** Current capabilities (Explore-all already applied). */
  caps: Caps;
  /** Transport position of the playing pattern (step absolute), or null when stopped. */
  playhead: { bar: number; step: number } | null;
  /** 8 labels (control-map knobLabels), optional 0..1 positions, and not-learned flags. */
  knobs: { labels: string[]; values?: (number | null)[]; notLearned?: boolean[] };
  /** 16 labels (bank A then B) for the current view, and not-learned flags. */
  pads: { labels: string[]; notLearned?: boolean[] };
  /** Current step highlights: feature ids, 'knob.N', 'pad.xN', 'widget:<id>'. */
  highlight?: string[];
  lesson?: LessonView | null;
  /** LEARN view list; shown in LEARN view when no lesson runs. */
  learn?: LearnUnit[];
  learnSelection?: string | null;
  /** Widget layout for the centre area; null/empty shows the "Start Unit 1" prompt. */
  widgets: WidgetSpec[] | null;
  /** MPK map (replaces the knob/pad strip while visible). */
  mpk?: MpkMapModel;
};

export type ScreenHandlers = {
  /** On-screen controls (SCREEN source only). */
  knob?(n: number, value: number): void;
  padDown?(pad: PadControl): void;
  padUp?(pad: PadControl): void;
  /** Step row click, 0..15 within the shown bar. */
  step?(index: number): void;
  view?(view: View): void;
  /** Always clickable. */
  exploreAll?(on: boolean): void;
  /** Always clickable: the MPK/SCREEN chip shows or hides the MPK map. */
  toggleMpkMap?(): void;
  learnSelect?(lessonId: string): void;
  lesson?: { answer?(choice: number): void; back?(): void; next?(): void; exit?(): void };
};
