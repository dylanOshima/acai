import { sfx, typewriter } from 'acai-audio'

// Two lines on a heavy manual typewriter, with the bell and carriage return between them.
export default sfx({ seed: 3, room: 0.25 }, (s) => {
  s.at(0.1, typewriter.typing({ text: 'It was a dark night\nand the phone rang.', wpm: 55 }))
})
