import { sfx, voice } from 'acai-audio'

// The five built-in speakers, one after another.
export default sfx({ seed: 1, room: 0.08 }, (s) => {
  let t = 0
  const next = (sound: ReturnType<typeof voice.say>) => { t = s.at(t, sound).end + 0.25 }
  next(voice.say({ text: 'I am the narrator, and I am made of code.', preset: 'narrator' }))
  next(voice.say({ text: 'I am the bright one. Do you like my voice?', preset: 'bright' }))
  next(voice.say({ text: 'I am deep, and I take my time.', preset: 'deep' }))
  next(voice.say({ text: 'I am a robot. I have no feelings.', preset: 'robot' }))
  next(voice.say({ text: 'And I only ever whisper.', preset: 'whisper' }))
})
