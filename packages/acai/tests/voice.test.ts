import { describe, expect, it } from 'vitest'
import { integratedLufs, truePeakDb } from '../../dsp/src/index'
import { bell, lintAudio, motion, render, sfx, track, drums, voice, wav, type SayOptions } from '../src/index'
import { collectFindings } from '../src/findings'
import { filter } from '../src/shape'
import { peakFreq, tone } from './helpers'
import { pronounce, readText } from '../src/voice/words'

const phones = (text: string) => readText(text).phrases.flatMap((p) => p.words.map((w) => w.phones.join(' ')))

describe('pronunciation', () => {
  it('knows ordinary words', () => expect(phones('Hello world')).toEqual(['HH AH0 L OW1', 'W ER1 L D']))
  it('says "the" and "a" as people do', () => {
    expect(phones('the cat')[0]).toBe('DH AH0')
    expect(phones('the apple')[0]).toBe('DH IY0')
    expect(phones('a cat')[0]).toBe('AH0')
  })
  it('takes a pronunciation in braces', () => expect(phones('say {AH0 S AA0 IY1} now')[1]).toBe('AH0 S AA0 IY1'))
  it.each([['7', 'seven'], ['42', 'forty two'], ['2026', 'two thousand twenty six'], ['1,250', 'one thousand two hundred fifty'], ['3.5', 'three point five'], ['50%', 'fifty percent'], ['1st', 'first'], ['22nd', 'twenty second'], ['$5', 'five dollars'], ['12000', 'one two zero zero zero']])('reads %s as %s', (n, words) => expect(phones(n)).toEqual(phones(words)))
  it('spells initials', () => expect(phones('the XPT')).toEqual(['DH IY0', 'EH1 K S', 'P IY1', 'T IY1']))
  it('builds unlisted words from known ones, silently', () => {
    const r = readText('keyframes')
    expect(r.phrases[0]!.words[0]!.phones.join(' ')).toMatch(/^K IY1 F R EY[12] M Z$/)
  })
  it('works out unknown words from spelling, and says so', () => {
    const r = readText('blorping zantivex')
    expect(r.guessed.map((g) => g.word)).toEqual(['blorping', 'zantivex'])
    expect(pronounce('blorp').phones.join(' ')).toMatch(/^B L AO1 R P$/)
  })
  it('splits phrases at punctuation and sees questions', () => {
    const r = readText('Is it ready? Yes, it is. What next?')
    expect(r.phrases.map((p) => [p.words.length, p.end])).toEqual([[3, 'rise'], [1, 'comma'], [2, 'fall'], [2, 'fall']])
  })
  it('takes long sentences in parts, breaking where a new thought starts', () => {
    const r = readText('The children laughed while the puppy chased its tail.')
    expect(r.phrases.map((p) => [p.words.map((w) => w.text).join(' '), p.end])).toEqual([['the children laughed while the puppy chased its tail', 'fall']])
    const long = readText('The young children laughed out loud while the puppy chased its tail.')
    expect(long.phrases.map((p) => [p.words[0]!.text, p.end])).toEqual([['the', 'link'], ['while', 'fall']])
  })
  it('reports characters it cannot read and empty text', () => {
    expect(readText('!!').phrases).toEqual([])
    expect(readText('hello 世界').unread).toEqual(['世界'])
    expect(readText('{K XX T}').unread).toEqual(['{K XX T}'])
  })
})

const spoken = (o: SayOptions, seed = 1) => voice.say(o).render({ seed }).left
/** Loudest frequency region between lo and hi in the middle of a held vowel. */
const resonance = (x: Float32Array, lo: number, hi: number): number => {
  const middle = x.slice(Math.floor(x.length * 0.4), Math.floor(x.length * 0.6))
  let best = lo, most = 0
  for (let hz = lo; hz <= hi; hz *= 1.04) {
    const f = filter(6)
    let e = 0
    for (const v of middle) e += f(v, hz).band ** 2
    if (e > most) { most = e; best = hz }
  }
  return best
}

describe('speech', () => {
  it('shapes vowels where a mouth would', () => {
    const say = (v: string, tract = 1) => spoken({ text: `{HH ${v} D}`, source: 'noise', tract, speed: 0.5 })
    expect(resonance(say('IY1'), 1200, 2600)).toBeGreaterThan(1900)
    expect(resonance(say('AA1'), 900, 2000)).toBeLessThan(1450)
    expect(resonance(say('IY1', 0.8), 1200, 3200)).toBeGreaterThan(resonance(say('IY1'), 1200, 2600) * 1.12)
  })
  it('speaks at the pitch asked for', () => {
    for (const pitch of [90, 220]) {
      const a = spoken({ text: '{M AA1 M}', pitch, expression: 0, speed: 0.5 })
      expect(peakFreq({ left: a, right: a }, pitch * 0.8, pitch * 1.25)).toBeCloseTo(pitch, -1)
    }
  })
  it('ends a question higher and a statement lower', () => {
    const end = (text: string) => { const a = spoken({ text, expression: 1, pitch: 120 }); const t = a.slice(-Math.round(0.25 * 48000)); return peakFreq({ left: t, right: t }, 60, 260) }
    expect(end('Is it a moon?')).toBeGreaterThan(end('It is a moon.') * 1.3)
  })
  it('knows its length before rendering, and speed changes it', () => {
    const slow = voice.say({ text: 'One, two, three.', speed: 0.7 }), fast = voice.say({ text: 'One, two, three.', speed: 1.4 })
    expect(slow.duration).toBeGreaterThan(fast.duration * 1.6)
    expect(Math.abs(slow.render({ seed: 1 }).left.length / 48000 - slow.duration)).toBeLessThan(0.001)
  })
  it('says a sound shared by two words once', () => {
    const seconds = (text: string) => voice.say({ text }).duration
    expect(seconds('{B IH1 G} {G EY1 M}')).toBeLessThan(seconds('{B IH1 G} {D EY1 M}') - 0.02)
  })
  it('moves its pitch with expression, and not at all without', () => {
    const at = (expression: number) => { const a = spoken({ text: 'My mother may remain.', pitch: 120, expression }); return [0.2, 0.45, 0.7, 0.9].map((x) => { const t = a.slice(Math.floor(a.length * x) - 3600, Math.floor(a.length * x) + 3600); return peakFreq({ left: t, right: t }, 70, 200) }) }
    const spread = (x: number[]) => Math.max(...x) / Math.min(...x)
    expect(spread(at(0))).toBeLessThan(1.04)
    expect(spread(at(0.5))).toBeGreaterThan(1.2)
  })
  it('is the same every time', () => expect(spoken({ text: 'Again.' })).toEqual(spoken({ text: 'Again.' })))
  it('voice() makes a whole file at -16 LUFS that lints clean, for every preset', () => {
    for (const preset of ['narrator', 'bright', 'deep', 'robot', 'whisper'] as const) {
      const r = render(voice({ text: 'This is a short test of my voice.', preset }))
      expect(Math.abs(integratedLufs(r.left, r.right, 48000) + 16), preset).toBeLessThan(0.7)
      expect(truePeakDb(r.left, r.right, 48000)).toBeLessThanOrEqual(-0.99)
      expect(lintAudio(r), preset).toEqual([])
    }
  })
  it('speaks with other sounds, in effects and in tracks', () => {
    const say = voice.say({ text: 'Hello there.', source: motion.whoosh() })
    expect(lintAudio(render(sfx({}, (s) => { s.at(0, say) })))).toEqual([])
    expect(render(track({ bars: 1 }, (t) => { t.steps('kick', drums.kick(), 'x... x... x... x...'); t.at(1, say, { name: 'voice' }) })).layers.map((l) => l.name)).toEqual(['kick', 'voice'])
  })
  it('without a source only consonants are left: no whisper is hidden under other sounds', () => {
    const quiet = { ...tone(200, 1, 1), render: () => ({ left: new Float32Array(48000), right: new Float32Array(48000) }) }
    const energy = (o: SayOptions) => spoken(o).reduce((a, v) => a + v * v, 0)
    expect(energy({ text: '{AA1 L OW1 W AA1}', source: quiet })).toBeLessThan(1e-9)
  })
  it('reports a guessed word as information, dull sources, unreadable text and missing files', () => {
    const codes = (o: SayOptions) => collectFindings(() => voice(o)).findings.map((f) => [f.code, f.severity])
    expect(codes({ text: 'My zantivex.' })).toEqual([['voice/guessed-word', 'info']])
    expect(codes({ text: 'Hello 世界' })).toEqual([['voice/unread-text', 'warning']])
    expect(codes({ text: '...' })).toEqual([['score/empty', 'error']])
    expect(codes({ text: 'Hi', pich: 3 } as never)).toEqual([['code/unknown-option', 'error']])
    expect(lintAudio(render(voice({ text: 'Hello.', source: tone(60, 1, 0.5) }))).map((f) => f.code)).toContain('voice/dull-source')
    expect(lintAudio(render(voice({ text: 'Hello.', source: bell.ding() })))).toEqual([])
    expect(collectFindings(() => wav('nowhere.wav')).findings[0]!.message).toMatch(/no file/)
  })
})
