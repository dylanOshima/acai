import { describe, expect, it } from 'vitest';
import concepts from '../lessons/concepts.json';
import { findTerms, validateRegistry, type ConceptRegistry } from '../src/lesson/concepts';
import { loadLibrary } from '../src/lesson/library';
import type { Lesson } from '../src/lesson/types';
import readout from '../widgets/readout/index';
import spectrum from '../widgets/spectrum/index';
import envelope from '../widgets/envelope/index';
import oscilloscope from '../widgets/oscilloscope/index';

const registry = concepts as ConceptRegistry;

describe('lessons/concepts.json', () => {
  it('parses as a valid registry with unique ids, terms and aliases', () => {
    expect(validateRegistry(registry)).toEqual([]);
    const ids = registry.concepts.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every concept has a term and a one-line definition', () => {
    for (const c of registry.concepts) {
      expect(c.term.trim().length, c.id).toBeGreaterThan(0);
      expect(c.definition.trim().length, c.id).toBeGreaterThan(10);
      expect(c.definition, c.id).not.toMatch(/\n/);
    }
  });

  it('seeds the concepts Units 1-13 need', () => {
    const ids = new Set(registry.concepts.map((c) => c.id));
    for (const id of [
      'sound-wave', 'oscillation', 'cycle', 'period', 'phase', 'amplitude', 'hertz', 'frequency', 'pitch', 'octave',
      'loudness', 'velocity', 'envelope', 'attack', 'decay', 'sustain', 'release', 'harmonic', 'overtone', 'spectrum',
      'timbre', 'waveform', 'sine-wave', 'triangle-wave', 'square-wave', 'sawtooth-wave', 'noise', 'filter', 'cutoff',
      'resonance', 'lfo', 'damping', 'pulse', 'bpm', 'beat', 'bar', 'subdivision', 'syncopation', 'note-name',
      'pitch-class', 'midi-number', 'equal-temperament', 'cent', 'semitone', 'whole-step', 'half-step', 'interval',
      'minor-third', 'major-third', 'perfect-fourth', 'perfect-fifth', 'consonance', 'beating', 'scale', 'major-scale',
      'minor-scale', 'pentatonic', 'tonic', 'scale-degree', 'tension', 'resolution', 'relative-key', 'mode', 'dorian',
      'mixolydian', 'key', 'key-signature', 'sharp', 'flat', 'transposition', 'circle-of-fifths',
    ]) expect(ids.has(id), id).toBe(true);
  });

  it('states the guardrail facts accurately', () => {
    const def = (id: string) => registry.concepts.find((c) => c.id === id)!.definition;
    expect(def('octave')).toMatch(/2:1/);
    expect(def('equal-temperament')).toMatch(/2\^\(1\/12\)/);
    expect(def('equal-temperament')).toMatch(/choice/);
    expect(def('cent')).toMatch(/1200/);
    expect(def('release')).toMatch(/note-off/);
    expect(def('damping')).toMatch(/energy/);
    expect(def('cutoff')).toMatch(/spectrum/);
    expect(def('consonance')).toMatch(/not the same as/);
  });
});

describe('validateRegistry', () => {
  it('rejects duplicate ids, duplicate terms, unknown protocol and missing fields', () => {
    const errors = validateRegistry({
      protocol: 2,
      concepts: [
        { id: 'pitch', term: 'pitch', definition: 'How high.' },
        { id: 'pitch', term: 'tone height', definition: 'Again.' },
        { id: 'tone', term: 'Pitch', definition: 'Clash.' },
        { id: 'Bad Id', term: '', definition: 3 },
      ],
    } as unknown as ConceptRegistry);
    expect(errors.some((e) => e.startsWith('$.protocol'))).toBe(true);
    expect(errors.some((e) => e.startsWith('$.concepts[1].id'))).toBe(true);
    expect(errors.some((e) => e.startsWith('$.concepts[2].term'))).toBe(true);
    expect(errors.some((e) => e.startsWith('$.concepts[3].id'))).toBe(true);
    expect(errors.some((e) => e.startsWith('$.concepts[3].term'))).toBe(true);
    expect(errors.some((e) => e.startsWith('$.concepts[3].definition'))).toBe(true);
  });
});

describe('findTerms', () => {
  const ids = (text: string) => findTerms(text, registry.concepts).map((m) => m.id);

  it('matches term and aliases case-insensitively as whole words with a plural s', () => {
    expect(ids('Watch the CENTS move')).toContain('cent');
    expect(ids('220 Hz')).toContain('hertz');
    expect(ids('a **cycle**')).toContain('cycle');
    expect(ids('two cycles')).toContain('cycle');
    expect(ids('the MIDI number 60')).toContain('midi-number');
    expect(ids('a half-step up')).toContain('half-step');
    expect(ids('a half step up')).toContain('half-step');
  });

  it('does not match inside other words', () => {
    expect(ids('ten percent')).not.toContain('cent');
    expect(ids('a recycled tune')).not.toContain('cycle');
    expect(ids('the oscillator')).not.toContain('oscillation');
    expect(ids('play some keys')).not.toContain('key');
    expect(ids('the third knob')).toEqual([]);
    expect(ids('how far the air swings')).toEqual([]);
  });
});

describe('loadLibrary concept rules', () => {
  const lesson = (id: string, unit: string, steps: Lesson['steps']): Lesson => ({
    protocol: 1, id, unit, title: id, objective: 'o', concepts: [], prerequisites: [], competence: 'explore', unlocks: [], steps,
  });
  const courseJson = {
    protocol: 1, baseline: [], baselineConcepts: ['pitch'],
    stages: [{ id: 'I', title: 'x', units: [{ id: 'u01', title: 'a', lessons: ['one'] }, { id: 'u02', title: 'b', lessons: ['two'] }] }],
  };

  it('knows concepts from earlier lessons and the baseline, and rejects a second introduction', () => {
    const lib = loadLibrary({
      courseJson,
      lessonJson: {
        two: lesson('two', 'u02', [
          { id: 's', kind: 'explain', title: 'Pitch and cycles', body: 'Each cycle repeats.', introduces: ['cycle'] },
        ]),
        one: lesson('one', 'u01', [
          { id: 's', kind: 'explain', title: 'Cycle', body: 'One **cycle**; its pitch.', introduces: ['cycle'],
            widgets: [{ id: 'n', type: 'readout', props: { fields: ['cents'] } }] },
        ]),
      },
    });
    expect(lib.courseErrors).toEqual([]);
    expect(lib.concepts.concepts.length).toBe(registry.concepts.length);
    expect(lib.lessons.one.conceptErrors).toEqual(['$.steps[0].widgets[0]: widget "readout" shows concept "cent" before it is introduced']);
    expect(lib.lessons.two.conceptErrors).toEqual(['$.steps[0].introduces[0]: concept "cycle" is already introduced in lesson "one"']);
  });

  it('reports an invalid registry and unknown baseline concepts as course errors', () => {
    const lib = loadLibrary({
      courseJson: { ...courseJson, baselineConcepts: ['wiggle'] },
      lessonJson: {},
      conceptsJson: { protocol: 1, concepts: [{ id: 'a', term: 'a', definition: 'x' }, { id: 'a', term: 'b', definition: 'y' }] },
    });
    expect(lib.courseErrors.some((e) => e.startsWith('$.baselineConcepts[0]'))).toBe(true);
    expect(lib.courseErrors.some((e) => e.startsWith('lessons/concepts.json $.concepts[1].id'))).toBe(true);
  });

  it('does not treat concepts.json as a lesson', () => {
    expect(loadLibrary().lessons.concepts).toBeUndefined();
  });
});

describe('widget concepts(props)', () => {
  it('readout maps each visible field to its concept', () => {
    expect(readout.concepts!({ fields: ['cents'] })).toEqual(['cent']);
    expect(readout.concepts!({ fields: ['hz', 'period'] })).toEqual(['hertz', 'period']);
    expect(readout.concepts!({ fields: ['note', 'midi'] })).toEqual(['note-name', 'midi-number']);
    expect([...readout.concepts!({})].sort()).toEqual(['cent', 'hertz', 'midi-number', 'note-name', 'period']);
  });

  it('spectrum, envelope and oscilloscope declare what they show', () => {
    expect(spectrum.concepts!({})).toEqual(['harmonic', 'spectrum']);
    expect(envelope.concepts!({})).toEqual(['envelope']);
    expect(oscilloscope.concepts!({ showPeriod: false })).toEqual([]);
    expect(oscilloscope.concepts!({ showPeriod: true })).toEqual(['period']);
  });

  it('every declared widget concept is in the registry', () => {
    const ids = new Set(registry.concepts.map((c) => c.id));
    const all = [
      ...readout.concepts!({}), ...spectrum.concepts!({}), ...envelope.concepts!({}),
      ...oscilloscope.concepts!({ showPeriod: true }),
    ];
    for (const id of all) expect(ids.has(id), id).toBe(true);
  });
});
