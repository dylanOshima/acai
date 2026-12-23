import { sfx, keyboard } from 'acai-audio'

// The same words on each kind of keyboard, one after another.
export default sfx({ seed: 7 }, (s) => {
  let time = 0
  for (const kind of ['thock', 'clicky', 'laptop'] as const) {
    time = s.at(time, keyboard.typing({ text: 'the quick brown fox', wpm: 85, switch: kind }), { name: kind }).end + 0.4
  }
})
