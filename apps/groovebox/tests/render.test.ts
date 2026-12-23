// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createScreen,
  defaultWidgets,
  learnList,
  notLearnedMask,
  type Screen,
  type ScreenHandlers,
  type ScreenModel,
} from '../src/ui/render';
import { createSession, type SessionState } from '../src/session/session';
import { LOCKED_LABEL } from '../src/control-map/control-map';
import { initialLessonState, type LessonState } from '../src/lesson/runtime';
import type { Course, Lesson } from '../src/lesson/types';
import type { WidgetModule, WidgetRegistry } from '../src/widgets/registry';
import { createLabState } from '../src/lab-state/lab-state';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import { createActivity } from '../src/ui/mpk-activity';

const all = { has: () => true };
const none = { has: () => false };
const knobLabelsOk = ['VOL A', 'VOL B', 'VOL C', 'VOL D', 'VOL E', 'VOL F', 'VOL G', 'VOL H'];
const padLabelsOk = Array.from({ length: 16 }, (_, i) => `P${i + 1}`);

const lesson: Lesson = {
  protocol: 1,
  id: 'u01-sound-as-a-wave',
  unit: 'u01',
  title: 'Sound as a wave',
  objective: 'See a wave',
  concepts: [],
  prerequisites: [],
  competence: 'explore',
  unlocks: [],
  steps: [
    { id: 's1', kind: 'hear', title: 'Listen', body: 'A tone is playing.' },
    {
      id: 's2',
      kind: 'predict',
      title: 'Predict the shape',
      body: 'What will you see?',
      quiz: { question: 'Which shape?', choices: ['Sine', 'Square'], answer: 0 },
      hints: [{ afterS: 5, text: 'Look at the trace' }],
      reveal: 'It was a sine.',
    },
  ],
};

const course: Course = {
  protocol: 1,
  baseline: [],
  stages: [
    {
      id: 'stage1',
      title: 'Stage I',
      units: [
        { id: 'u01', title: 'Sound as a wave', lessons: ['u01-sound-as-a-wave', 'u01-b'] },
        { id: 'u02', title: 'Pitch', lessons: [] },
      ],
    },
  ],
};

let root: HTMLElement;
let screen: Screen;
let session: SessionState;
const lab = createLabState({ scheduler: () => () => {} });

function model(o: Partial<ScreenModel> = {}): ScreenModel {
  return {
    session,
    source: 'screen',
    caps: all,
    playhead: null,
    knobs: { labels: knobLabelsOk },
    pads: { labels: padLabelsOk },
    widgets: null,
    ...o,
  };
}

function make(handlers: ScreenHandlers = {}, registry: WidgetRegistry = {}): Screen {
  return createScreen(root, handlers, { lab, dispatch: () => {}, theme: DEFAULT_TOKENS }, registry);
}

beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
  session = createSession();
});
afterEach(() => {
  screen?.destroy();
  root.remove();
});

const q = (sel: string) => root.querySelector(sel) as HTMLElement;
const qa = (sel: string) => [...root.querySelectorAll(sel)] as HTMLElement[];

describe('top bar', () => {
  it('shows pattern, bar n/m, tempo, view tabs, source and Explore-all', () => {
    session.project.patterns[0].bars = 4;
    screen = make();
    screen.update(model({ playhead: { bar: 2, step: 34 } }));
    expect(q('.tb-pattern').textContent).toContain('1');
    expect(q('.tb-bar').textContent).toBe('bar 3/4');
    expect(q('.tb-tempo').textContent).toContain('120');
    expect(qa('.view-tab').map((t) => t.dataset.view)).toEqual(['track', 'step', 'sound', 'fx', 'learn', 'map']);
    expect(q('.view-tab.active').dataset.view).toBe(session.view);
    expect(q('.tb-source').textContent).toBe('SCREEN');
    expect(q('.explore-all').getAttribute('aria-pressed')).toBe('false');
    screen.update(model({ source: 'mpk' }));
    expect(q('.tb-source').textContent).toBe('MPK');
  });

  it('only the root element carries the .screen layout class', () => {
    // Regression: the SCREEN source chip had class "screen", inherited the root rule
    // `.screen { min-height: 100vh; display: flex }` and stretched the top bar to full height.
    screen = make();
    screen.update(model({ source: 'screen' }));
    const host = q('.screen').parentElement!;
    expect(host.querySelectorAll('.screen').length).toBe(1);
  });

  it('Explore-all is always clickable', () => {
    const exploreAll = vi.fn();
    screen = make({ exploreAll });
    screen.update(model({ source: 'mpk' }));
    q('.explore-all').click();
    expect(exploreAll).toHaveBeenCalledWith(true);
  });
});

describe('track list', () => {
  it('draws 8 tracks with mini lane previews', () => {
    session.project.patterns[0].lanes[1] = [{ step: 4, note: 36, vel: 100, len: 1 }];
    session.selectedTrack = 1;
    screen = make();
    screen.update(model());
    expect(qa('.trk').length).toBe(8);
    expect(q('.trk.sel').dataset.track).toBe('1');
    const cells = qa('.trk[data-track="1"] .mini i');
    expect(cells.length).toBe(16);
    expect(cells[4].classList.contains('on')).toBe(true);
    expect(cells[5].classList.contains('on')).toBe(false);
  });
});

describe('widget area', () => {
  it('shows a Start Unit 1 prompt when there are no widgets', () => {
    screen = make();
    screen.update(model({ widgets: null }));
    expect(q('.start-prompt').textContent).toContain('Start Unit 1 in LEARN');
  });

  it('mounts widget specs into the widget host, once per distinct layout', () => {
    const mount = vi.fn((el: HTMLElement) => {
      el.append(Object.assign(document.createElement('span'), { className: 'fake' }));
      return { update() {}, destroy() {} };
    });
    const fake: WidgetModule = { type: 'oscilloscope', name: 'Scope', props: {}, mount };
    screen = make({}, { oscilloscope: fake });
    const specs = [{ id: 'w1', type: 'oscilloscope' }];
    screen.update(model({ widgets: specs }));
    screen.update(model({ widgets: [...specs] }));
    expect(mount).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.widget-host [data-widget="w1"] .fake')).not.toBeNull();
    expect(q('.start-prompt')).toBeNull();
  });

  it('defaultWidgets keeps only widget types in capabilities', () => {
    const caps = { has: (id: string) => id === 'widget.oscilloscope' || id === 'widget.readout' };
    expect(defaultWidgets(caps).map((w) => w.type)).toEqual(['oscilloscope', 'readout']);
    expect(defaultWidgets(none)).toEqual([]);
  });

  it('highlights widgets named by widget:<id>', () => {
    const fake: WidgetModule = { type: 'readout', name: 'R', props: {}, mount: () => ({ update() {}, destroy() {} }) };
    screen = make({}, { readout: fake });
    screen.update(model({ widgets: [{ id: 'r1', type: 'readout' }], highlight: ['widget:r1'] }));
    expect(q('[data-widget="r1"]').classList.contains('hl')).toBe(true);
  });
});

describe('lesson panel', () => {
  it('is hidden without a lesson', () => {
    screen = make();
    screen.update(model({ lesson: null }));
    expect(q('.lesson-panel').hidden).toBe(true);
    expect(root.querySelector('.screen')!.classList.contains('no-lesson')).toBe(true);
  });

  it('shows title, body, quiz, hints, reveal, nav and progress dots with a lesson', () => {
    const answer = vi.fn();
    const next = vi.fn();
    const back = vi.fn();
    const state: LessonState = { ...initialLessonState(), lessonId: lesson.id, stepIndex: 1, hintsShown: 1, passed: true, quizAnswer: 0 };
    screen = make({ lesson: { answer, next, back } });
    screen.update(model({ source: 'mpk', lesson: { lesson, state, canAdvance: true } }));
    const panel = q('.lesson-panel');
    expect(panel.hidden).toBe(false);
    expect(q('.ls-k').textContent).toContain('Sound as a wave');
    expect(q('.ls-t').textContent).toBe('Predict the shape');
    expect(q('.ls-b').textContent).toBe('What will you see?');
    expect(q('.quiz-q').textContent).toBe('Which shape?');
    const choices = qa('.quiz-choice');
    expect(choices.map((c) => c.textContent)).toEqual(['B1 Sine', 'B2 Square']);
    expect(choices[0].classList.contains('chosen')).toBe(true);
    expect(qa('.hint').map((h) => h.textContent)).toEqual(['Look at the trace']);
    expect(q('.reveal').textContent).toBe('It was a sine.');
    const dots = qa('.dots i');
    expect(dots.length).toBe(2);
    expect(dots[0].classList.contains('done')).toBe(true);
    expect(dots[1].classList.contains('cur')).toBe(true);
    // always clickable, even with MPK as the source
    choices[1].click();
    q('.ls-next').click();
    q('.ls-back').click();
    expect(answer).toHaveBeenCalledWith(1);
    expect(next).toHaveBeenCalled();
    expect(back).toHaveBeenCalled();
  });

  it('hides reveal until passed and disables next when it cannot advance', () => {
    const state: LessonState = { ...initialLessonState(), lessonId: lesson.id, stepIndex: 1 };
    screen = make();
    screen.update(model({ lesson: { lesson, state, canAdvance: false } }));
    expect(q('.reveal')).toBeNull();
    expect(qa('.hint').length).toBe(0);
    expect((q('.ls-next') as HTMLButtonElement).disabled).toBe(true);
    expect((q('.ls-back') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('lesson card (spec §3.3)', () => {
  const state0: LessonState = { ...initialLessonState(), lessonId: lesson.id, stepIndex: 0 };
  const key = (k: string, shiftKey = k !== k.toLowerCase()) =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true }));

  it('renders the card inside the centre and hides the side column in a lesson', () => {
    screen = make();
    screen.update(model({ lesson: { lesson, state: state0, canAdvance: false } }));
    const card = q('.lesson-card');
    expect(card).toBeTruthy();
    expect(card.hidden).toBe(false);
    expect(q('.centre').contains(card)).toBe(true);
    expect(q('.side').hidden).toBe(true);
    expect(root.querySelector('.screen')!.classList.contains('side-open')).toBe(false);
  });

  it('keeps the side column for the LEARN list', () => {
    session.view = 'learn';
    screen = make();
    screen.update(model({ lesson: null, learn: learnList(course, { 'u01-sound-as-a-wave': lesson }, []) }));
    expect(q('.side').hidden).toBe(false);
    expect(q('.side').contains(q('.learn-panel'))).toBe(true);
    expect(q('.lesson-card').hidden).toBe(true);
  });

  it('collapse button shrinks the card to a pill with the step title and n/m; the pill expands it', () => {
    screen = make();
    screen.update(model({ lesson: { lesson, state: state0, canAdvance: false } }));
    q('.ls-collapse').click();
    const card = q('.lesson-card');
    expect(card.classList.contains('collapsed')).toBe(true);
    const pill = q('.ls-pill');
    expect(pill.textContent).toContain(lesson.steps[0].title);
    expect(pill.textContent).toContain(`1/${lesson.steps.length}`);
    expect(q('.ls-b')).toBeNull();
    pill.click();
    expect(card.classList.contains('collapsed')).toBe(false);
    expect(q('.ls-b')).toBeTruthy();
  });

  it("key 'H' toggles the card, and the collapsed state is per step", () => {
    screen = make();
    screen.update(model({ lesson: { lesson, state: state0, canAdvance: false } }));
    key('H');
    expect(q('.lesson-card').classList.contains('collapsed')).toBe(true);
    screen.update(model({ lesson: { lesson, state: { ...state0, stepIndex: 1 }, canAdvance: false } }));
    expect(q('.lesson-card').classList.contains('collapsed')).toBe(false);
    screen.update(model({ lesson: { lesson, state: state0, canAdvance: false } }));
    expect(q('.lesson-card').classList.contains('collapsed')).toBe(true);
    key('H');
    expect(q('.lesson-card').classList.contains('collapsed')).toBe(false);
    key('h'); // plain h is a note key, not the toggle
    expect(q('.lesson-card').classList.contains('collapsed')).toBe(false);
  });

  it("ignores 'H' without a lesson", () => {
    screen = make();
    screen.update(model({ lesson: null }));
    key('H');
    expect(q('.lesson-card').hidden).toBe(true);
  });
});

describe('LEARN list', () => {
  const lessons = { 'u01-sound-as-a-wave': lesson, 'u01-b': { error: 'bad json' } };

  it('learnList derives available / done / locked / error / coming soon', () => {
    const locked: Lesson = { ...lesson, id: 'u01-c', prerequisites: ['u01-sound-as-a-wave'] };
    const c: Course = {
      ...course,
      stages: [{ ...course.stages[0], units: [{ ...course.stages[0].units[0], lessons: ['u01-sound-as-a-wave', 'u01-b', 'u01-c'] }, course.stages[0].units[1]] }],
    };
    const units = learnList(c, { ...lessons, 'u01-c': locked }, []);
    expect(units.map((u) => u.id)).toEqual(['u01', 'u02']);
    expect(units[0].lessons.map((l) => l.state)).toEqual(['available', 'error', 'locked']);
    expect(units[0].lessons[1].error).toBe('bad json');
    expect(units[1].comingSoon).toBe(true);
    const done = learnList(c, { ...lessons, 'u01-c': locked }, ['u01-sound-as-a-wave']);
    expect(done[0].lessons.map((l) => l.state)).toEqual(['done', 'error', 'available']);
  });

  it('shows u01 and coming-soon units in LEARN view', () => {
    session.view = 'learn';
    const learnSelect = vi.fn();
    screen = make({ learnSelect });
    screen.update(model({ learn: learnList(course, lessons, []), learnSelection: 'u01-sound-as-a-wave' }));
    const units = qa('.learn-unit');
    expect(units.map((u) => u.dataset.unit)).toEqual(['u01', 'u02']);
    expect(units[0].textContent).toContain('Sound as a wave');
    expect(units[1].classList.contains('coming-soon')).toBe(true);
    expect(units[1].textContent).toContain('coming soon');
    const items = qa('.learn-lesson');
    expect(items[0].classList.contains('sel')).toBe(true);
    expect(items[1].classList.contains('error')).toBe(true);
    expect(items[1].textContent).toContain('bad json');
    items[0].click();
    expect(learnSelect).toHaveBeenCalledWith('u01-sound-as-a-wave');
  });

  it('shows resume (n/m) for a paused lesson', () => {
    session.view = 'learn';
    screen = make();
    const long: Lesson = { ...lesson, steps: Array.from({ length: 6 }, (_, i) => ({ ...lesson.steps[0], id: `s${i}` })) };
    const units = learnList(course, { ...lessons, 'u01-sound-as-a-wave': long }, [], { 'u01-sound-as-a-wave': 3 });
    expect(units[0].lessons[0].resume).toEqual({ step: 3, total: 6 });
    screen.update(model({ learn: units }));
    expect(q('[data-lesson="u01-sound-as-a-wave"]').textContent).toContain('resume (4/6)');
    // nothing to resume at step 1, or once done
    expect(learnList(course, lessons, [], { 'u01-sound-as-a-wave': 0 })[0].lessons[0].resume).toBeUndefined();
    expect(learnList(course, lessons, ['u01-sound-as-a-wave'], { 'u01-sound-as-a-wave': 3 })[0].lessons[0].resume).toBeUndefined();
  });

  it('is not shown outside LEARN view', () => {
    session.view = 'track';
    screen = make();
    screen.update(model({ learn: learnList(course, lessons, []) }));
    expect(root.querySelector('.learn-panel')!.hasAttribute('hidden')).toBe(true);
  });
});

describe('step row', () => {
  it('marks on-steps and the playhead of the shown bar', () => {
    session.project.patterns[0].bars = 2;
    session.project.patterns[0].lanes[0] = [
      { step: 0, note: 60, vel: 100, len: 1 },
      { step: 20, note: 60, vel: 100, len: 1 },
    ];
    screen = make();
    screen.update(model({ playhead: { bar: 1, step: 22 } }));
    const steps = qa('.steps .st');
    expect(steps.length).toBe(16);
    expect(steps[4].classList.contains('on')).toBe(true);
    expect(steps[0].classList.contains('on')).toBe(false);
    expect(steps[6].classList.contains('ph')).toBe(true);
    expect(qa('.steps .st.ph').length).toBe(1);
  });

  it('shows the step page in STEP view and clicks only in SCREEN source', () => {
    session.project.patterns[0].lanes[0] = [{ step: 3, note: 60, vel: 100, len: 1 }];
    session.view = 'step';
    const step = vi.fn();
    screen = make({ step });
    screen.update(model({ playhead: null }));
    expect(qa('.steps .st.on').map((s) => s.dataset.step)).toEqual(['3']);
    expect(qa('.steps .st.ph').length).toBe(0);
    qa('.steps .st')[5].click();
    expect(step).toHaveBeenCalledWith(5);
    screen.update(model({ source: 'mpk' }));
    qa('.steps .st')[6].click();
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('view tabs stay clickable with MPK as the source; locked tabs stay disabled', () => {
    const view = vi.fn();
    screen = make({ view });
    screen.update(model({ source: 'mpk', caps: { has: (c: string) => c !== 'view.step' } }));
    const learn = q('.view-tab[data-view="learn"]') as HTMLButtonElement;
    expect(learn.disabled).toBe(false);
    learn.click();
    expect(view).toHaveBeenCalledWith('learn');
    const step = q('.view-tab[data-view="step"]') as HTMLButtonElement;
    expect(step.disabled).toBe(true);
    step.click();
    expect(view).not.toHaveBeenCalledWith('step');
  });
});

describe('knob strip', () => {
  it('labels knobs per view; locked knobs show · · ·', () => {
    const labels = [...knobLabelsOk];
    labels[2] = LOCKED_LABEL;
    screen = make();
    screen.update(model({ knobs: { labels } }));
    const kn = qa('.kn');
    expect(kn.length).toBe(8);
    expect(kn[2].querySelector('.kl')!.textContent).toBe('· · ·');
    expect(kn[2].classList.contains('locked')).toBe(true);
    expect(kn[0].querySelector('.kl')!.textContent).toBe('VOL A');
  });

  it('highlighted knob gets class hl', () => {
    screen = make();
    screen.update(model({ highlight: ['knob.3', 'pad.b2', 'view.step', 'ui.explore-all'] }));
    expect(qa('.kn.hl').map((k) => k.dataset.knob)).toEqual(['3']);
    expect(qa('.pd.hl').map((p) => p.dataset.pad)).toEqual(['pad.b2']);
    expect(q('.view-tab[data-view="step"]').classList.contains('hl')).toBe(true);
    expect(q('.explore-all').classList.contains('hl')).toBe(true);
  });

  it('is focusable and interactive only in SCREEN source', () => {
    const knob = vi.fn();
    screen = make({ knob });
    screen.update(model({ source: 'screen', knobs: { labels: knobLabelsOk, values: [0.5, 0, 0, 0, 0, 0, 0, 0] } }));
    const k1 = q('.kn[data-knob="1"]');
    expect(k1.tabIndex).toBe(0);
    expect(k1.getAttribute('role')).toBe('slider');
    k1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(knob).toHaveBeenCalledTimes(1);
    expect(knob.mock.calls[0][0]).toBe(1);
    expect(knob.mock.calls[0][1]).toBeGreaterThan(0.5);
    k1.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    expect(knob).toHaveBeenCalledTimes(2);
    expect(knob.mock.calls[1][1]).toBeLessThan(knob.mock.calls[0][1]);

    screen.update(model({ source: 'mpk' }));
    expect(k1.hasAttribute('tabindex')).toBe(false);
    k1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(knob).toHaveBeenCalledTimes(2);
  });

  it('locked knobs do nothing', () => {
    const knob = vi.fn();
    const labels = [...knobLabelsOk];
    labels[0] = LOCKED_LABEL;
    screen = make({ knob });
    screen.update(model({ knobs: { labels } }));
    q('.kn[data-knob="1"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(knob).not.toHaveBeenCalled();
  });

  it('shows not-learned-yet markers under Explore-all', () => {
    session.exploreAll = true;
    screen = make();
    screen.update(model({
      knobs: { labels: knobLabelsOk, notLearned: [false, true, false, false, false, false, false, false] },
      pads: { labels: padLabelsOk, notLearned: padLabelsOk.map((_, i) => i === 9) },
    }));
    expect(qa('.kn.not-learned').map((k) => k.dataset.knob)).toEqual(['2']);
    expect(q('.kn.not-learned .nl').textContent).toBe('not learned yet');
    expect(qa('.pd.not-learned').map((p) => p.dataset.pad)).toEqual(['pad.b2']);
    session.exploreAll = false;
    screen.update(model({ knobs: { labels: knobLabelsOk, notLearned: [false, true, false, false, false, false, false, false] } }));
    expect(qa('.kn.not-learned').length).toBe(0);
  });

  it('notLearnedMask flags labels revealed only by Explore-all', () => {
    expect(notLearnedMask(['A', 'B', ''], ['A', LOCKED_LABEL, ''])).toEqual([false, true, false]);
  });
});

describe('pad strip', () => {
  it('labels pads per view, · · · when locked, presses only in SCREEN source', () => {
    const padDown = vi.fn();
    const padUp = vi.fn();
    const labels = [...padLabelsOk];
    labels[8] = LOCKED_LABEL;
    screen = make({ padDown, padUp });
    screen.update(model({ pads: { labels } }));
    const pads = qa('.pd');
    expect(pads.length).toBe(16);
    expect(pads[0].textContent).toContain('P1');
    expect(pads[8].classList.contains('locked')).toBe(true);
    pads[0].dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    pads[0].dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(padDown).toHaveBeenCalledWith('pad.a1');
    expect(padUp).toHaveBeenCalledWith('pad.a1');
    pads[8].dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(padDown).toHaveBeenCalledTimes(1);
    screen.update(model({ source: 'mpk', pads: { labels } }));
    pads[1].dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(padDown).toHaveBeenCalledTimes(1);
  });
});

describe('MPK map', () => {
  const mpk = (feed: (a: ReturnType<typeof createActivity>) => void = () => {}, visible = true, now = 100) => {
    const a = createActivity();
    feed(a);
    return { visible, activity: a.snapshot(), transport: { rew: '◂ view', ff: 'view ▸', play: 'Play', stop: 'Stop', rec: 'Record' }, now };
  };
  const qm = (s: string) => root.querySelector<HTMLElement>(s)!;

  it('is hidden and the knob/pad strip shown when toggled off', () => {
    screen = make();
    screen.update(model({ mpk: mpk(undefined, false) }));
    expect(qm('.mpk-map').hidden).toBe(true);
    expect(qm('.screen').classList.contains('mpk-map-on')).toBe(false);
  });

  it('labels pads (shown bank + other bank), knobs and transport for the current view', () => {
    screen = make();
    screen.update(model({ mpk: mpk() }));
    expect(qm('.mpk-map').hidden).toBe(false);
    expect(qm('.screen').classList.contains('mpk-map-on')).toBe(true);
    expect(qm('.mpk-pad[data-pad="1"] .mpk-lbl').textContent).toBe('P1');
    expect(qm('.mpk-pad[data-pad="1"] .mpk-alt').textContent).toBe('B: P9');
    expect(qm('.mpk-knob[data-knob="2"] .mpk-lbl').textContent).toBe('VOL B');
    expect(qm('.mpk-btn[data-control="ff"] .mpk-lbl').textContent).toBe('view ▸');
    expect(qm('.mpk-bank').textContent).toBe('BANK A');
  });

  it('lights up what is pressed and switches to the bank last heard', () => {
    screen = make();
    screen.update(model({
      mpk: mpk((a) => {
        a.feed({ kind: 'control', event: { control: 'pad.b2', type: 'press' } }, 90);
        a.feed({ kind: 'noteOn', note: 60, velocity: 100 }, 95);
      }),
    }));
    expect(qm('.mpk-bank').textContent).toBe('BANK B');
    expect(qm('.mpk-pad[data-pad="2"]').classList.contains('down')).toBe(true);
    expect(qm('.mpk-pad[data-pad="2"] .mpk-lbl').textContent).toBe('P10');
    expect(root.querySelectorAll('.mpk-key.down').length).toBe(1);
    expect(qm('.mpk-last').textContent).toContain('Key C4');
  });

  it('in a lesson, shows bank B (quiz answers, back/next) until a pad is heard', () => {
    screen = make();
    const lessonView = { lesson, state: initialLessonState(), canAdvance: false };
    screen.update(model({ lesson: lessonView, mpk: mpk() }));
    expect(qm('.mpk-bank').textContent).toBe('BANK B');
    expect(qm('.mpk-pad[data-pad="1"] .mpk-lbl').textContent).toBe('P9');
    // once a bank A pad is hit, the map follows the hardware again
    screen.update(model({ lesson: lessonView, mpk: mpk((a) => a.feed({ kind: 'control', event: { control: 'pad.a2', type: 'press' } }, 50)) }));
    expect(qm('.mpk-bank').textContent).toBe('BANK A');
  });

  it('explains unmapped MIDI with a warning line', () => {
    screen = make();
    screen.update(model({ mpk: mpk((a) => a.unmapped({ type: 'note', channel: 9, number: 44, value: 100 }, 99)) }));
    expect(qm('.mpk-last').textContent).toContain('note 44 (ch 10)');
    expect(qm('.mpk-last').classList.contains('warn')).toBe(true);
  });

  it('the MPK/SCREEN chip toggles the map', () => {
    const toggleMpkMap = vi.fn();
    screen = make({ toggleMpkMap });
    screen.update(model({ mpk: mpk() }));
    expect(qm('.tb-source').getAttribute('aria-pressed')).toBe('true');
    qm('.tb-source').click();
    expect(toggleMpkMap).toHaveBeenCalledOnce();
  });
});

describe('MPK map lesson highlights', () => {
  const mk = (hl: string[]) => {
    const a = createActivity();
    return model({
      highlight: hl,
      mpk: { visible: true, activity: a.snapshot(), transport: { rec: 'Record' }, now: 100 },
    });
  };
  const hls = (s: string) => [...root.querySelectorAll<HTMLElement>(s)];

  it('keys highlights every key; key.60 only that key; transport and pad b8', () => {
    screen = make();
    screen.update(mk(['keys']));
    expect(hls('.mpk-key.hl').length).toBe(37);
    screen.update(mk(['key.60', 'transport.rec', 'pad.b8']));
    expect(hls('.mpk-key.hl').length).toBe(1);
    expect(hls('.mpk-btn.hl').map((b) => b.dataset.control)).toEqual(['rec']);
    expect(hls('.mpk-pad.hl').map((p) => p.dataset.pad)).toEqual(['8']);
  });
});
