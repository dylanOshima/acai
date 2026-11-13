import { describe, it, expect } from 'vitest';
import { loadLibrary } from '../src/lesson/library';
import type { Lesson } from '../src/lesson/types';
import course from '../lessons/course.json';

const U01 = 'u01-sound-as-a-wave';

// A valid lesson copied from u01 with its identity changed: lives in unit `unit`, id `id`.
function fixture(id: string, unit: string): Lesson {
  const base = loadLibrary().lessons[U01].lesson as Lesson;
  return { ...base, id, unit, title: `Fixture ${id}`, prerequisites: [] };
}

const unitOf = (lib: ReturnType<typeof loadLibrary>, id: string) =>
  lib.course.stages.flatMap((s) => s.units).find((u) => u.id === id);

describe('unit lessons come from lesson files', () => {
  it('gives a unit with empty lessons every bundled lesson whose unit matches, ordered by id', () => {
    const lib = loadLibrary({
      courseJson: course,
      lessonJson: {
        [U01]: loadLibrary().lessons[U01].lesson,
        'u02-zeta': fixture('u02-zeta', 'u02'),
        'u02-alpha': fixture('u02-alpha', 'u02'),
      },
    });
    expect(unitOf(lib, 'u02')?.lessons).toEqual(['u02-alpha', 'u02-zeta']);
    expect(lib.lessons['u02-alpha'].errors).toEqual([]);
    expect(lib.lessons['u02-zeta'].errors).toEqual([]);
    expect(lib.courseErrors).toEqual([]);
  });

  it('treats a missing lessons key the same as an empty list', () => {
    const { lessons: _omitted, ...u02 } = course.stages[0].units[1];
    const raw = {
      ...course,
      stages: [{ ...course.stages[0], units: [u02] }],
    };
    const lib = loadLibrary({
      courseJson: raw,
      lessonJson: { 'u02-alpha': fixture('u02-alpha', 'u02') },
    });
    expect(unitOf(lib, 'u02')?.lessons).toEqual(['u02-alpha']);
    expect(lib.courseErrors).toEqual([]);
  });

  it('leaves units without matching lesson files as coming soon', () => {
    const lib = loadLibrary({
      courseJson: course,
      lessonJson: { [U01]: loadLibrary().lessons[U01].lesson, 'u02-alpha': fixture('u02-alpha', 'u02') },
    });
    expect(unitOf(lib, 'u03')?.lessons).toEqual([]);
    expect(unitOf(lib, 'u22')?.lessons).toEqual([]);
    expect(lib.courseErrors).toEqual([]);
  });

  it('keeps an explicit lesson list even when more lesson files match the unit', () => {
    const lib = loadLibrary({
      courseJson: {
        ...course,
        stages: [{ id: 'I', title: 'x', units: [{ id: 'u02', title: 'y', lessons: ['u02-zeta'] }] }],
      },
      lessonJson: {
        'u02-zeta': fixture('u02-zeta', 'u02'),
        'u02-alpha': fixture('u02-alpha', 'u02'),
      },
    });
    expect(unitOf(lib, 'u02')?.lessons).toEqual(['u02-zeta']);
  });

  it('reports a lesson whose unit is not in the course', () => {
    const lib = loadLibrary({
      courseJson: course,
      lessonJson: { 'u99-orphan': fixture('u99-orphan', 'u99') },
    });
    expect(lib.lessons['u99-orphan'].errors.some((e) => e.includes('not listed in the course'))).toBe(true);
  });
});
