// v2 screen (spec §3 "Screen"): top bar, track list, centre widget area, lesson panel /
// LEARN list, step row, knob strip, pad strip. Styles: screen.css (on top of theme.css).
//
// createScreen builds the frame once; update(model) refreshes it. The widget host is
// stable and only remounted when the widget layout changes, so widgets keep their state.
import { STEPS_PER_BAR } from '../model';
import { LOCKED_LABEL } from '../control-map/control-map';
import { discoverWidgets, mountLayout, type MountedLayout, type WidgetContext, type WidgetRegistry, type WidgetSpec } from '../widgets/registry';
import { el } from './dom';
import { renderTopBar } from './top-bar';
import { renderTrackList } from './track-list';
import { renderLessonPanel } from './lesson-panel';
import { renderLearnList } from './learn-list';
import { createStrips } from './strips';
import { createMpkMap } from './mpk-map';
import type { Caps, ScreenHandlers, ScreenModel } from './screen-types';

export type * from './screen-types';
export { learnList, type LessonIndex } from './learn-list';
export { barSteps } from './track-list';

/** Widgets shown outside a lesson, in this order, when their `widget.<type>` feature is in caps. */
export const DEFAULT_WIDGET_TYPES = ['oscilloscope', 'spectrum', 'envelope', 'readout'] as const;

export function defaultWidgets(caps: Caps): WidgetSpec[] {
  return DEFAULT_WIDGET_TYPES.filter((t) => caps.has(`widget.${t}`)).map((t) => ({ id: `default-${t}`, type: t }));
}

/**
 * Flags labels that are usable now but locked without Explore-all: pass the labels
 * computed with current caps and the labels computed with learned-only caps.
 */
export function notLearnedMask(shown: readonly string[], learned: readonly string[]): boolean[] {
  return shown.map((l, i) => l !== LOCKED_LABEL && l !== '' && learned[i] === LOCKED_LABEL);
}

/** Bar shown in the step row and mini previews: the step page in STEP view, else the playing bar. */
export function shownBar(m: ScreenModel): number {
  const s = m.session;
  const bars = s.project.patterns[s.project.current]?.bars ?? 1;
  if (s.view === 'step' || !m.playhead) return Math.min(s.stepPage, bars - 1);
  return Math.floor(m.playhead.step / STEPS_PER_BAR) % bars;
}

export type Screen = {
  update(model: ScreenModel): void;
  /** Forward an animation frame to mounted widgets. */
  frame(now: number): void;
  /** The centre area element widgets mount into. */
  widgetHost: HTMLElement;
  destroy(): void;
};

export function createScreen(
  root: HTMLElement,
  handlers: ScreenHandlers,
  widgetCtx: Omit<WidgetContext, 'props'>,
  registry: WidgetRegistry = discoverWidgets(),
): Screen {
  const frame = el('div', 'screen gb phosphor scanlines');
  const top = el('div', 'top-slot');
  const main = el('div', 'main');
  const tracks = el('div', 'tracks-slot');
  const centre = el('div', 'centre');
  const prompt = el('div', 'start-prompt-slot');
  const widgetHost = el('div', 'widget-host');
  centre.append(prompt, widgetHost);
  const side = el('div', 'side');
  const lessonPanel = el('div', 'lesson lesson-panel');
  const learnPanel = el('div', 'lesson learn-panel');
  side.append(lessonPanel, learnPanel);
  main.append(tracks, centre, side);
  const strips = createStrips(handlers);
  const mpkMap = createMpkMap(handlers);
  strips.root.append(mpkMap.root);
  frame.append(top, main, strips.root);
  root.replaceChildren(frame);

  let layout: MountedLayout | null = null;
  let layoutKey = '';

  const mountWidgets = (specs: WidgetSpec[]) => {
    const key = JSON.stringify(specs);
    if (key === layoutKey) return;
    layout?.destroy();
    layout = null;
    layoutKey = key;
    if (specs.length) layout = mountLayout(widgetHost, specs, widgetCtx, registry);
  };

  return {
    widgetHost,
    update(m) {
      const hl = new Set(m.highlight ?? []);
      const bar = shownBar(m);
      const hasLesson = !!m.lesson;
      frame.classList.toggle('no-lesson', !hasLesson);
      frame.classList.toggle('source-screen', m.source === 'screen');

      top.replaceChildren(renderTopBar(m, handlers, hl));
      tracks.replaceChildren(renderTrackList(m, bar));

      const specs = m.widgets ?? [];
      mountWidgets(specs);
      prompt.replaceChildren(...(specs.length ? [] : [el('div', 'start-prompt', 'Start Unit 1 in LEARN  ·  [ / ] to change view')]));
      for (const w of widgetHost.querySelectorAll<HTMLElement>('[data-widget]')) {
        w.classList.toggle('hl', hl.has(`widget:${w.dataset.widget}`));
      }

      renderLessonPanel(lessonPanel, m.lesson, handlers);
      const showLearn = !hasLesson && m.session.view === 'learn' && !!m.learn;
      learnPanel.hidden = !showLearn;
      if (showLearn) renderLearnList(learnPanel, m.learn!, m.learnSelection ?? null, handlers);
      else learnPanel.replaceChildren();
      frame.classList.toggle('side-open', hasLesson || showLearn);

      strips.update(m, bar, hl);
      mpkMap.update(m, hl);
      frame.classList.toggle('mpk-map-on', !!m.mpk?.visible);
    },
    frame(now) { layout?.frame(now); },
    destroy() {
      layout?.destroy();
      layout = null;
      layoutKey = '';
      frame.remove();
    },
  };
}
