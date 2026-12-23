import { track, drums, synths } from 'acai-audio'

// One kick, snare and hat, each made once and repeated. The layers come in one at a time.
const kick = drums.kick()
const snare = drums.snare()
const hat = drums.hat()

export default track({ bpm: 96 }, (t) => {
  t.section('kick', 2, (t) => {
    t.steps('kick', kick, 'x... x... x... x...')
  })
  t.section('and snare', 2, (t) => {
    t.steps('kick', kick, 'x... x... x... x...')
    t.steps('snare', snare, '.... x... .... x...')
  })
  t.section('and hat', 2, (t) => {
    t.steps('kick', kick, 'x... ..x. x.x. ....')
    t.steps('snare', snare, '.... x... .... x..o')
    t.steps('hat', hat, 'x.x. x.x. x.x. x.xo')
  })
  t.section('and bass', 4, (t) => {
    t.steps('kick', kick, 'x... ..x. x.x. ....')
    t.steps('snare', snare, '.... x... .... x..o')
    t.steps('hat', hat, 'x.x. x.x. x.x. x.xo')
    t.notes('bass', synths.bass(), '<c2 c2 ab1 bb1>', { rhythm: 'x-.. ..x- x-x- ..x-' })
  })
  t.duck('bass', { by: 'kick' })
})
