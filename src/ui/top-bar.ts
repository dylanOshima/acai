// Top bar: pattern, bar n/m, tempo, view tabs, input source, Explore-all toggle.
import { VIEWS } from '../model';
import { button, el } from './dom';
import type { ScreenHandlers, ScreenModel } from './screen-types';

export function renderTopBar(m: ScreenModel, h: ScreenHandlers, hl: Set<string>): HTMLElement {
  const s = m.session;
  const p = s.project;
  const bars = p.patterns[p.current]?.bars ?? 1;
  const bar = (m.playhead?.bar ?? 0) % bars;
  const screen = m.source === 'screen';

  const top = el('div', 'bar top-bar');
  top.append(el('span', 'logo', 'AÇAÍ'));
  const pat = el('span', 'chip tb-pattern', `P${p.current + 1}`);
  if (s.queuedPattern !== null) pat.append(el('span', 'dim', ` → P${s.queuedPattern + 1}`));
  top.append(pat, el('span', 'chip tb-bar', `bar ${bar + 1}/${bars}`), el('span', 'chip tb-tempo', `♩ ${Math.round(p.tempo)}`));
  if (hl.has('transport.tempo')) top.querySelector('.tb-tempo')!.classList.add('hl');

  const tabs = el('div', 'view-tabs', undefined, { role: 'tablist' });
  for (const v of VIEWS) {
    const locked = !m.caps.has(`view.${v}`);
    let cls = 'view-tab';
    if (v === s.view) cls += ' active';
    if (locked) cls += ' locked';
    if (hl.has(`view.${v}`)) cls += ' hl';
    const t = button(cls, v.toUpperCase(), () => { if (m.source === 'screen' && !locked) h.view?.(v); }, {
      role: 'tab',
      'aria-selected': String(v === s.view),
      'data-view': v,
    });
    t.disabled = !screen || locked;
    tabs.append(t);
  }
  top.append(tabs, el('span', 'sp'));

  const mapOn = !!m.mpk?.visible;
  top.append(
    button(`chip tb-source${screen ? ' is-screen' : ''}${mapOn ? ' map-on' : ''}`, screen ? 'SCREEN' : 'MPK', () => h.toggleMpkMap?.(), {
      'aria-pressed': String(mapOn),
      title: mapOn ? 'Hide the MPK map' : 'Show the MPK map',
    }),
  );
  const ex = button(`explore-all${hl.has('ui.explore-all') ? ' hl' : ''}`, 'Explore all', () => h.exploreAll?.(!s.exploreAll), {
    'aria-pressed': String(s.exploreAll),
  });
  top.append(ex);
  return top;
}
