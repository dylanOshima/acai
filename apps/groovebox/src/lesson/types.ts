// Lesson protocol 1 types (spec §6). Data only.

export type TrackId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';

export interface Unit {
  id: string;
  title: string;
  /** Explicit lesson ids; missing or [] = take every bundled lesson whose `unit` matches. */
  lessons?: string[];
  milestone?: string;
}

export interface Stage {
  id: string;
  title: string;
  units: Unit[];
}

export interface Course {
  protocol: 1;
  baseline: string[]; // feature ids
  baselineConcepts?: string[]; // concept ids known before any lesson (spec §4.1)
  stages: Stage[];
}

export type Competence = 'explore' | 'understand' | 'apply';

export interface LessonSetup {
  selectTrack?: TrackId;
  instrument?: { track: TrackId; id: string; params?: Record<string, number> };
  transport?: 'stopped' | 'playing';
}

export interface Lesson {
  protocol: 1;
  id: string;
  unit: string;
  title: string;
  objective: string;
  concepts: string[];
  prerequisites: string[]; // lesson ids
  competence: Competence;
  setup?: LessonSetup;
  scope?: string[]; // lessonScope (default = baseline ∪ unlocked ∪ step grants)
  unlocks: string[];
  steps: Step[];
  /** On completion: restore the start snapshot, then re-apply `keep` final values, then `set`. */
  finish?: LessonFinish;
}

export interface LessonFinish {
  keep?: string[];
  set?: { target: string; value: unknown }[];
}

export type StepKind = 'hear' | 'predict' | 'modify' | 'observe' | 'apply' | 'explain' | 'play';

export interface WidgetInstance {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  bind?: Record<string, string>; // prop name -> target path
}

export interface Quiz {
  question: string;
  choices: string[];
  answer?: number; // omit for a pure prediction
  feedback?: { correct?: string; incorrect?: string };
}

export interface Hint {
  afterS: number;
  text: string;
}

export interface Step {
  id: string;
  kind: StepKind;
  title: string;
  body: string;
  introduces?: string[]; // concept ids this step names for the first time (spec §4.1)
  widgets?: WidgetInstance[]; // omit = keep previous
  grant?: string[];
  highlight?: string[]; // feature ids, 'knob.N', 'pad.xN', 'widget:<instanceId>'
  modifiers?: Modifier[];
  quiz?: Quiz;
  check?: Condition;
  hints?: Hint[];
  reveal?: string;
  advance?: 'manual' | 'auto';
  timerS?: number;
}

export type Modifier =
  | { type: 'set'; target: string; value: unknown }
  | { type: 'limit'; target: string; min: number; max: number }
  | { type: 'knobAssign'; knob: number; target: string }
  | { type: 'drone'; track: TrackId; on: boolean }
  | { type: 'preset'; track: TrackId; id?: string; params: Record<string, number> }
  | { type: 'snapshot'; slot: 'A' | 'B'; compare?: boolean }
  | { type: 'ghost'; widget: string; props: Record<string, unknown> }
  | { type: 'view'; view: string }
  | { type: 'metronome'; on: boolean; accent?: boolean }
  | { type: 'transport'; play: boolean }
  | { type: 'tempo'; bpm: number };

export type ModifierType = Modifier['type'];

export type Condition =
  | { op: 'between'; target: string; min: number; max: number }
  | { op: 'equals'; target: string; value: unknown; tolerance?: number }
  | { op: 'changed'; target: string }
  | { op: 'changedBy'; target: string; ratio?: number; delta?: number }
  | { op: 'noteOn'; note?: number; count?: number }
  | { op: 'quiz'; result: 'answered' | 'correct' }
  | { op: 'stepsOn'; track: TrackId; steps: number[]; exact?: boolean }
  | { op: 'elapsed'; s: number }
  | { op: 'notesPlayed'; notes?: number[]; pitchClasses?: number[]; ordered?: boolean; count?: number }
  | { op: 'interval'; semitones: number; simultaneous?: boolean }
  | { op: 'pitchClasses'; set: number[]; exact?: boolean }
  | { op: 'rhythm'; track: TrackId; steps: number[]; toleranceSteps?: number }
  | { op: 'holdFor'; s: number; cond: Condition }
  | { op: 'all'; conds: Condition[] }
  | { op: 'any'; conds: Condition[] }
  | { op: 'not'; cond: Condition };

export type ConditionOp = Condition['op'];

export const PROTOCOL = 1;
export const TRACK_IDS: readonly TrackId[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const STEP_KINDS: readonly StepKind[] = ['hear', 'predict', 'modify', 'observe', 'apply', 'explain', 'play'];
export const MODIFIER_TYPES: readonly ModifierType[] = [
  'set', 'limit', 'knobAssign', 'drone', 'preset', 'snapshot', 'ghost', 'view', 'metronome', 'transport', 'tempo',
];
export const CONDITION_OPS: readonly ConditionOp[] = [
  'between', 'equals', 'changed', 'changedBy', 'noteOn', 'quiz', 'stepsOn', 'elapsed', 'notesPlayed', 'interval', 'pitchClasses', 'rhythm', 'holdFor', 'all', 'any', 'not',
];
