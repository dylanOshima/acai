# Voices

```ts
import { voice } from 'acai-audio'

export default voice({ text: 'Your order is ready to collect.', preset: 'narrator' })
```

`voice(options)` is a whole file. `voice.say(options)` is the same speech as a sound, for `s.at` or `t.at`.

## Say what it is first

The voice is synthetic and sounds it: understandable, with a computer's character, closer to an old speech
chip than to a person. That suits robots, characters, games, interfaces, and sounds that talk. If the user wants a
narrator who passes for human, tell them this one will not, before you spend time on it. Render a line if they want
to judge, and suggest a recording or a neural voice, which `wav('narration.wav')` can place in the mix.

It cannot copy a real person. Do not tune it to pass for one.

## Choosing a voice

| Wanted | Try |
|---|---|
| Clear reading | `preset: 'narrator'` |
| Friendly, higher | `preset: 'bright'` |
| Weighty, slow | `preset: 'deep'`, perhaps `speed: 0.9` |
| Machine | `preset: 'robot'`, which is flat on purpose |
| Friendly robot | `preset: 'robot'` with `pitch: 170`, `tract: 0.85`, `expression: 0.6` |
| Secret, eerie | `preset: 'whisper'` |
| Small creature | `tract: 0.8` with a higher `pitch` |
| Giant | `tract: 1.25` with a lower `pitch` |
| A choir of machines | `source: 'strings'`, slower |

`tract` is the size of the speaker and `pitch` is the note. Change them together, or it sounds like a person
putting on a voice. `expression` runs from flat to lively.

## Making a sound talk

`source` takes any Acai sound and shapes it into words:

```ts
import { sfx, voice, drums } from 'acai-audio'

// A cymbal, first as itself, and then speaking.
const cymbal = drums.crash()

export default sfx({ seed: 1, room: 0.1 }, (s) => {
  s.at(0, cymbal)
  s.at(2.5, voice.say({ text: 'I used to be a cymbal.', source: cymbal }))
})
```

Bright, steady sounds work best: cymbals, wind, strings, noise, a crowd. Low or short ones have too little
to shape, and lint says so. Play the plain sound first and the trick is much easier to follow.
`wav('crowd.wav')` uses a recording; its path starts from the sound file's folder.

## Making words clear

You cannot hear a wrong word, so prevent it:

- Read every `voice/guessed-word` note. It means the word was not in the dictionary, which is usual for names
  and brands, and it shows the sounds that will be said. Tell the user, and if they look wrong, write the right ones: `'Welcome to {AH0 S AA0 IY1}.'` These are the
  CMU dictionary's symbols; the digit after a vowel is its stress, with 1 the strongest.
- Write what should be spoken: "ten percent", "version two". Spell out unusual abbreviations, dates and units.
- Prefer short sentences, and use commas where a reader would breathe.
- Single words are the hardest to make out. "Download is complete" is clearer than "Complete".
- "J" and "ch" sounds are the least reliable. If a line depends on one and the wording is yours, choose another word.
- Keep `speed` between 0.85 and 1.15 when every word matters, and show the words on screen if you can.

If the wording is the user's, keep it, and tell them which words to listen for.
