import { sfx, voice, motion, drums, keyboard, bell } from 'acai-audio'

// Ordinary sounds, each heard as it is and then shaped until it speaks.
const wind = motion.whoosh({ duration: 1.6 })
const cymbal = drums.crash()
const bells = bell.chime({ pitch: 300, decay: 2.5, mood: 'sparkle', brightness: 0.9 })
const typing = keyboard.typing({ text: 'words from keys', wpm: 130 })

export default sfx({ seed: 1, room: 0.1 }, (s) => {
  let t = 0
  const pair = (sound: typeof wind, text: string, heard: number) => {
    s.at(t, sound)
    t = s.at(t + heard, voice.say({ text, source: sound })).end + 0.7
  }
  pair(wind, 'I am the wind, and I can talk.', 1.8)
  pair(cymbal, 'I used to be a cymbal.', 3)
  pair(bells, 'We are bells, singing words.', 2.6)
  pair(typing, 'Every key press is saying this.', 2)
  t = s.at(t, voice.say({ text: 'And we are a choir of strings.', source: 'strings', pitch: 130, speed: 0.85 })).end
})
