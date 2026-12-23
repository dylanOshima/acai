import { track, drums, synths, motion, type Layers } from 'acai-audio'

// A whole piece, 40 bars, from code alone: warm, mid-tempo, made to sit under a video.
const kick = drums.kick({ punch: 0.55, pitch: 49 })
const snare = drums.snare({ snap: 0.55, length: 0.3 })
const bass = synths.bass({ brightness: 0.45, punch: 0.6 })
const keys = synths.keys({ brightness: 0.55 })
const pad = synths.pad({ brightness: 0.45 })

const verseChords = '<Am9 Fmaj7 C G/B>'
const chorusChords = '<Fmaj7 G Am7 Em7 Fmaj7 G C G/B>'

const groove = (t: Layers) => {
  t.steps('kick', kick, 'x... ..x. x... .... | x... ..x. x..x ....')
  t.steps('snare', snare, '.... x... .... x... | .... x... .... x..o')
  t.steps('hat', drums.hat(), 'x.o. x.o. x.o. x.oo')
}

const chorus = (t: Layers) => {
  t.at(1, drums.crash(), { name: 'crash', pan: 0.2 })
  t.steps('kick', kick, 'x... x... x... x... | x... x... x... x.x.')
  t.steps('snare', snare, '.... x... .... x... | .... x..o .... x...')
  t.steps('clap', drums.clap(), '.... x... .... x...', { level: -4 })
  t.steps('hat', drums.hat(), 'x.o. x.o. x.o. x.o.')
  t.steps('open hat', drums.openHat({ length: 0.4 }), '..x. ..x. ..x. ..x.', { level: -2 })
  t.notes('bass', bass, '<f1 g1 a1 e1 f1 g1 c2 b1>', { rhythm: '..x- x-x- ..x- x-x-' })
  t.chords('pad', pad, chorusChords)
  t.chords('arp', synths.pluck({ length: 0.4 }), chorusChords, { arp: 'up', pan: -0.3 })
  t.notes('lead', synths.lead({ brightness: 0.6 }),
    `<[a4@3 c5@3 e5@2] [d5@6 b4@2] [c5@3 b4@3 a4@2] [b4@4 g4@4]
      [a4@3 c5@3 e5@2] [g5@3 d5@5] [e5@6 d5 c5] [~@4 g4@2 b4@2]>`, { echo: 0.3 })
}

export default track({ bpm: 108, seed: 4, swing: 0.15 }, (t) => {
  t.section('intro', 4, (t) => {
    t.chords('pad', pad, verseChords, { fade: 'in', level: 2 })
    t.chords('keys', keys, verseChords, { arp: 'updown', rhythm: 'x-x- x-x- x-x- x-x-', echo: 0.25 })
    t.at(3, motion.riser({ duration: 4.4 }), { name: 'riser', level: -8 })
  })

  t.section('verse', 8, (t) => {
    groove(t)
    t.notes('bass', bass, '<a1 f1 c2 b1>', { rhythm: 'x--. ..x- ..x- x-..' })
    t.chords('keys', keys, verseChords, { rhythm: 'x--- ..x- ---- ..x-' })
    t.notes('bell', synths.bell(), '<~ ~ ~ ~ [~ e5 ~ c5] [~ a4@3] [~ g5 ~ e5] [~ d5@3]>', { echo: 0.4, level: -2, pan: 0.3 })
  })

  t.section('build', 4, (t) => {
    t.steps('kick', kick, 'x... x... x... x...')
    t.steps('snare', snare, 'x... x... x... x... | x... x... x... x... | x.x. x.x. x.x. x.x. | xxxx xxxx xxxx ....', { fade: 'in', level: -2 })
    t.steps('hat', drums.hat(), 'x.x. x.x. x.x. x.x.')
    t.notes('bass', bass, '<f1 f1 g1 g1>', { rhythm: 'x-x- x-x- x-x- x-x-' })
    t.chords('pad', pad, '<Fmaj7 Fmaj7 G G>', { fade: 'in', level: 3 })
    t.at(3, motion.riser({ duration: 4.4 }), { name: 'riser', level: -5 })
  })

  t.section('chorus', 8, chorus)

  t.section('break', 4, (t) => {
    t.at(1, motion.impact(), { name: 'impact', level: -4 })
    t.chords('pad', pad, verseChords)
    t.notes('bell', synths.bell(), '<[e5 ~ b4 ~] [a4 ~ c5 ~] [g4 ~ e5 ~] [d5@3 b4]>', { echo: 0.4 })
    t.steps('shaker', drums.shaker(), 'x.o. x.o. x.o. x.oo', { pan: -0.2 })
    t.at(3, motion.riser({ duration: 4.4 }), { name: 'riser', level: -6 })
    t.steps('tom', drums.tom(), '.... .... .... .... | .... .... .... .... | .... .... .... .... | .... .... x.x. x.xX')
  })

  t.section('last chorus', 8, (t) => {
    chorus(t)
    t.chords('keys', keys, chorusChords, { rhythm: 'x--x --x- x--x --x-' })
    t.steps('shaker', drums.shaker(), 'x.o. x.o. x.o. x.oo', { pan: -0.2 })
  })

  t.section('outro', 4, (t) => {
    t.at(1, drums.crash(), { name: 'crash', pan: 0.2 })
    t.chords('pad', synths.pad({ brightness: 0.45, release: 3 }), '<Fmaj7 G C C>', { level: 1 })
    t.chords('keys', keys, '<Fmaj7 G C C>', { arp: 'up', rhythm: 'x-x- x-x- x--- ----', echo: 0.4 })
    t.notes('bass', bass, '<f1 g1 c2 c2>', { rhythm: 'x--- ---- ---- ----' })
    t.notes('lead', synths.lead({ brightness: 0.3 }), '<[a4@3 c5@3 e5@2] [d5@6 b4@2] c5 ~>', { echo: 0.4, level: -2 })
  })

  t.duck(['bass', 'pad', 'arp'], { by: 'kick', amount: 0.55 })
})
