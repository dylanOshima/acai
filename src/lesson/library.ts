// Bundled lesson library (spec §6): discovers lessons/course.json and lessons/<id>.json at
// build time with import.meta.glob and validates them against the live feature and widget
// registries. Invalid lessons stay listed (with errors) but must not be started.
import { buildRegistry } from '../features/features';
import { discoverPlugins } from '../engine/plugins';
import { discoverWidgets } from '../widgets/registry';
import { courseLessonIds, validateCourse, validateLesson, type WidgetSchemas } from './validate';
import type { Course, Lesson } from './types';

const globbed = import.meta.glob('../../lessons/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

const COURSE_FILE = 'course';

const baseName = (path: string): string => path.replace(/^.*\//, '').replace(/\.json$/, '');

export interface LessonEntry {
  id: string;
  /** The parsed file; only safe to start when `errors` is empty. */
  lesson: Lesson;
  errors: string[];
}

export interface Library {
  course: Course;
  courseErrors: string[];
  lessons: Record<string, LessonEntry>;
}

export interface LibraryOptions {
  /** Overrides for tests; default = the bundled files. */
  courseJson?: unknown;
  lessonJson?: Record<string, unknown>;
  featureIds?: Iterable<string>;
  widgetSchemas?: WidgetSchemas;
}

function bundled(): { course: unknown; lessons: Record<string, unknown> } {
  let course: unknown;
  const lessons: Record<string, unknown> = {};
  for (const [path, json] of Object.entries(globbed)) {
    const name = baseName(path);
    if (name === COURSE_FILE) course = json;
    else lessons[name] = json;
  }
  return { course, lessons };
}

/** Feature ids known to this build: static features + discovered plugins and widgets. */
export function defaultFeatureIds(): string[] {
  const plugins = discoverPlugins();
  return buildRegistry({
    instruments: plugins.filter((p) => p.kind === 'instrument'),
    effects: plugins.filter((p) => p.kind === 'effect'),
    widgets: Object.keys(discoverWidgets()),
  }).all;
}

export function defaultWidgetSchemas(): WidgetSchemas {
  const out: WidgetSchemas = {};
  for (const [type, w] of Object.entries(discoverWidgets())) out[type] = w.props;
  return out;
}

const EMPTY_COURSE: Course = { protocol: 1, baseline: [], stages: [] };

/**
 * Fills each unit that lists no lessons with the lesson files whose `unit` matches, ordered by id.
 * Units with an explicit (non-empty) list keep it.
 */
function withUnitLessons(course: Course, rawLessons: Record<string, unknown>): Course {
  const byUnit = new Map<string, string[]>();
  for (const [file, raw] of Object.entries(rawLessons)) {
    const lesson = raw as Lesson | null;
    if (typeof lesson?.unit !== 'string') continue;
    const id = typeof lesson.id === 'string' ? lesson.id : file;
    byUnit.set(lesson.unit, [...(byUnit.get(lesson.unit) ?? []), id]);
  }
  return {
    ...course,
    stages: course.stages.map((s) => ({
      ...s,
      units: Array.isArray(s.units)
        ? s.units.map((u) => (u.lessons?.length ? u : { ...u, lessons: [...(byUnit.get(u.id) ?? [])].sort() }))
        : s.units,
    })),
  };
}

export function loadLibrary(opts: LibraryOptions = {}): Library {
  const files = opts.courseJson !== undefined && opts.lessonJson !== undefined ? null : bundled();
  const rawCourse = opts.courseJson ?? files?.course;
  const rawLessons = opts.lessonJson ?? files?.lessons ?? {};
  const featureIds = [...(opts.featureIds ?? defaultFeatureIds())];
  const widgetSchemas = opts.widgetSchemas ?? defaultWidgetSchemas();

  let course: Course;
  let courseErrors: string[];
  if (rawCourse === undefined) {
    course = EMPTY_COURSE;
    courseErrors = ['lessons/course.json is missing'];
  } else {
    courseErrors = validateCourse(rawCourse as Course, { featureIds });
    // Keep a partly invalid course browsable as long as its stage list is usable.
    const usable = typeof rawCourse === 'object' && rawCourse !== null && Array.isArray((rawCourse as Course).stages);
    course = usable ? withUnitLessons(rawCourse as Course, rawLessons) : EMPTY_COURSE;
  }

  const unitOf = new Map<string, string>();
  for (const s of course.stages ?? []) for (const u of s.units ?? []) for (const l of u.lessons ?? []) unitOf.set(l, u.id);
  for (const id of courseLessonIds(course)) {
    if (!(id in rawLessons)) courseErrors.push(`$: course lists lesson ${JSON.stringify(id)} but lessons/${id}.json is missing`);
  }

  const lessons: Record<string, LessonEntry> = {};
  for (const [file, raw] of Object.entries(rawLessons)) {
    const lesson = raw as Lesson;
    const errors = validateLesson(lesson, { featureIds, widgetSchemas, course });
    const id = typeof lesson?.id === 'string' ? lesson.id : file;
    if (id !== file) errors.push(`$.id: ${JSON.stringify(id)} does not match its file name ${JSON.stringify(`${file}.json`)}`);
    const unit = unitOf.get(id);
    if (unit === undefined) errors.push(`$.id: lesson ${JSON.stringify(id)} is not listed in the course`);
    else if (lesson?.unit !== unit) errors.push(`$.unit: expected ${JSON.stringify(unit)} (the course lists it there), got ${JSON.stringify(lesson?.unit)}`);
    lessons[id] = { id, lesson, errors };
  }
  return { course, courseErrors, lessons };
}
