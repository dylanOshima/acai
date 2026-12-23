import { track, drums, synths, voice } from 'acai-audio'

// Sound effects, music and speech in one file: a robot over a beat.
export default track({ bpm: 104, seed: 2 }, (t) => {
  const robot = (text: string) => voice.say({ text, preset: 'robot', pitch: 110, speed: 1.1 })

  t.section('intro', 2, (t) => {
    t.chords('pad', synths.pad({ attack: 0.05 }), '<Am7 Fmaj7>')
    t.at(1.5, robot('Welcome to {AH0 S AA0 IY1}.'), { name: 'voice', echo: 0.3 })
  })
  t.section('beat', 8, (t) => {
    t.steps('kick', drums.kick(), 'x... ..x. x.x. ....')
    t.steps('snare', drums.snare(), '.... x... .... x..o')
    t.steps('hat', drums.hat(), 'x.x. x.x. x.x. x.xo')
    t.notes('bass', synths.bass(), '<a1 f1 c2 g1>', { rhythm: 'x-.. ..x- x-x- ..x-' })
    t.chords('pad', synths.pad(), '<Am7 Fmaj7 C G>', { level: -3 })
    t.at(1, robot('This is the kick.'), { name: 'voice' })
    t.at(3, robot('This is the snare.'), { name: 'voice' })
    t.at(5, robot('Nobody recorded anything.'), { name: 'voice' })
    t.at(7, robot('It is all made of code.'), { name: 'voice', echo: 0.3 })
  })
  t.duck('bass', { by: 'kick' })
  t.duck('pad', { by: 'voice', amount: 0.4, recover: 0.6 })
})
