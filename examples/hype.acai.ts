import { track, drums, synths, motion, type Layers } from 'acai-audio'

// A high-energy backing track for launches, trailers and montages. Change the settings, then render.
//
// At 128 bpm one bar is 1.875 s, so these land on whole seconds, ready for your cuts:
//    0 s  intro      7.5 s  build      15 s  first drop
//   30 s  break     37.5 s  build      45 s  second drop      60 s  last hit
//
// Shorter: remove sections at the bottom. Build + drop + end is 22.5 s; intro + build + drop + end is 30 s.

const BPM = 128
// One chord per bar, and the bass note under each. Keep them in step.
const CHORDS = '<Fm Db Ab Eb>'
const BASS = '<f1 db2 ab1 eb2>'
// The tune: one [...] per bar. x@3 is three times as long. This 3-3-2 rhythm is what makes it push.
const HOOK = `<[f5@3 ab5@3 g5@2]   [f5@3 db5@3 eb5@2]  [eb5@3 c5@3 eb5@2]   [g5@3 bb4@3 eb5@2]
               [f5@3 ab5@3 c6@2]   [ab5@3 f5@3 eb5@2]  [eb5@3 ab5@3 c6@2]   [bb5@3 g5@3 ~@2]>`
const PUSH = 'x-.x -.x- x-.x -.x-' // the chords' rhythm in the drop

const BAR = (4 * 60) / BPM
const kick = drums.kick({ punch: 0.85, pitch: 50, length: 0.32, grit: 0.3 })
const clap = drums.clap({ spread: 0.6, length: 0.25 })
const bass = synths.bass({ brightness: 0.6, punch: 0.7, grit: 0.5 })
const wall = synths.saws({ brightness: 0.75, punch: 0.6 })

const intro = (t: Layers) => {
  t.chords('arp', synths.pluck({ brightness: 0.35, length: 0.35 }), CHORDS, { arp: 'up', fade: 'in', echo: 0.3 })
  t.steps('kick', kick, 'x... .... .... .... | x... .... .... .... | x... .... x... .... | x... .... x... x...', { level: -3 })
  t.at(1, motion.impact({ size: 0.8 }), { name: 'impact', level: -4 })
}

// Everything speeds up, then one beat of silence. The gap makes the drop feel bigger.
const build = (t: Layers) => {
  t.steps('snare', drums.snare({ snap: 0.6, length: 0.2 }),
    'x... x... x... x... | x... x... x... x... | x.x. x.x. x.x. x.x. | xxxx xxxx xxxx ....', { fade: 'in' })
  t.steps('kick', kick, 'x... x... x... x... | x... x... x... x... | x... x... x... x... | x... x... x... ....', { level: -2 })
  t.chords('arp', synths.pluck({ brightness: 0.6, length: 0.3 }), CHORDS, { arp: 'up', rhythm: 'x-x- x-x- x-x- x-x- | x-x- x-x- x-x- x-x- | x-x- x-x- x-x- x-x- | x-x- x-x- x-x- ....' })
  t.at(1, motion.riser({ duration: BAR * 3.75, noise: 0.6 }), { name: 'riser', level: -3 })
}

const drop = (t: Layers) => {
  t.at(1, drums.crash(), { name: 'crash', pan: 0.2 })
  t.at(1, motion.impact({ size: 0.9, punch: 0.8 }), { name: 'impact', level: -3 })
  t.steps('kick', kick, 'x... x... x... x...', { level: 1 })
  t.steps('clap', clap, '.... x... .... x... | .... x... .... x.oo')
  t.steps('hat', drums.hat({ brightness: 0.6 }), 'xoxo xoxo xoxo xoxo', { level: 1, pan: 0.15 })
  t.steps('open hat', drums.openHat({ length: 0.3 }), '..x. ..x. ..x. ..x.', { level: 2 })
  t.notes('bass', bass, BASS, { rhythm: '..xx ..xx ..xx ..xx' })
  t.chords('wall', wall, CHORDS, { rhythm: PUSH, level: 4 })
  t.notes('hook', synths.lead({ brightness: 0.75, vibrato: 0.2 }), HOOK, { echo: 0.2, level: 3 })
}

const rest = (t: Layers) => {
  t.at(1, motion.impact({ size: 1, decay: 3 }), { name: 'impact', level: -3 })
  t.steps('kick', kick, 'x... .... ..x. ....', { level: -3 })
  t.steps('clap', clap, '.... .... x... ....', { level: -2 })
  t.chords('pad', synths.pad({ brightness: 0.5 }), CHORDS)
  t.notes('bell', synths.bell(), HOOK, { echo: 0.4 })
}

// The second drop adds to the first, so it still goes up.
const biggerDrop = (t: Layers) => {
  drop(t)
  t.steps('shaker', drums.shaker(), 'x.xx x.xx x.xx x.xx', { pan: -0.3, level: 2 })
  t.chords('arp', synths.pluck({ brightness: 0.7, length: 0.25 }), CHORDS, { arp: 'updown', rhythm: 'xxxx xxxx xxxx xxxx', pan: -0.3 })
  t.steps('tom', drums.tom(), '.... .... .... .... | .... .... .... .... | .... .... .... .... | .... .... ..x. x.xx')
}

const end = (t: Layers) => {
  t.at(1, motion.impact({ size: 1, punch: 0.8, decay: 2.5 }), { name: 'impact' })
  t.at(1, drums.crash(), { name: 'crash', pan: 0.2 })
  t.chords('wall', synths.saws({ brightness: 0.6, release: 1.2 }), 'Fm', { rhythm: 'x... .... .... ....', level: 4 })
  t.notes('bass', bass, 'f1', { rhythm: 'x-.. .... .... ....' })
}

export default track({ bpm: BPM, seed: 1 }, (t) => {
  t.section('intro', 4, intro)
  t.section('build', 4, build)
  t.section('drop', 8, drop)
  t.section('break', 4, rest)
  t.section('build 2', 4, build)
  t.section('drop 2', 8, biggerDrop)
  t.section('end', 1, end)

  // The pump: everything steps back at each kick.
  t.duck(['wall', 'bass', 'arp', 'pad'], { by: 'kick', amount: 0.75, recover: 0.22 })
})
