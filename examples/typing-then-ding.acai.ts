import { sfx, keyboard, bell } from 'acai-audio'

// Someone types a short message, then it is done.
export default sfx({ seed: 1 }, (s) => {
  const typing = s.at(0.1, keyboard.typing({ text: 'hello world', wpm: 80 }))
  s.at(typing.end + 0.1, bell.ding({ brightness: 0.6 }), { level: -4 })
})
