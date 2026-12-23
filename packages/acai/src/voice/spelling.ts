import { VOWELS } from './phones'

/**
 * English spelling to sound, for words no dictionary has. Each rule is [before, letters, after, phonemes]; the first
 * match wins. In the contexts, # is one or more vowels, ^ one consonant, : any number of consonants, % a common
 * ending and $ the edge of the word.
 */
const RULES = `
$|a|$|EY
|ar|o|ER
|ar|#|EH R
|ass|$|AE S
|able|$|AH B AH L
|age|$|IH JH
|air||EH R
|ai||EY
|ay||EY
|augh||AO
|au||AO
|aw||AO
|alk||AO K
|all||AO L
|al|$|AH L
|ange||EY N JH
|ar||AA R
|a|^e$|EY
|a|^i|EY
|a|^y|EY
|a|$|AH
|a|tion|EY
|a||AE
|bb||B
|b||B
|cch||K
|ck||K
|ch||CH
$s|c|i|
|ci|a|SH
|ci|o|SH
|c|e|S
|c|i|S
|c|y|S
|cc||K
|c||K
|dge||JH
|dd||D
|d||D
#:|ed|$|D
|eau||OW
|ear||IH R
|ea||IY
|eer||IH R
|ee||IY
|eigh||EY
|ei||IY
|ew||UW
|er|$|ER
|er|^|ER
|er|#|EH R
|ere|$|IH R
|ey|$|IY
|eu||UW
$^|e|$|IY
$:|e|$|IY
|e|$|
|es|$|Z
|e|^e$|IY
|e||EH
|ff||F
|f||F
|gg||G
$|gh||G
|gh||
$|gn||N
|g|e|JH
|g|i|JH
|g|y|JH
|g||G
$|h||HH
|h|#|HH
|h||
|igh||AY
|ign|$|AY N
|ild|$|AY L D
|ind|$|AY N D
|ing|$|IH NG
|ique|$|IY K
|ie|$|AY
|ie||IY
|ir||ER
|i|$|IY
|i|^e$|AY
|i|^es$|AY
|io||IY OW
|ia||IY AH
|i||IH
|j||JH
$|kn||N
|kk||K
|k||K
^|le|$|AH L
|ll||L
|l||L
|mm||M
|mb|$|M
|m||M
|ng|$|NG
|nk||NG K
|nn||N
|n|g|NG
|n||N
|oar||AO R
|oa||OW
|oi||OY
|oo|k|UH
|oor||AO R
|oo||UW
|ough||AO
|ould||UH D
|ous|$|AH S
|our||AO R
|ou||AW
|ow|$|OW
|ow||AW
|oy||OY
|oe|$|OW
|or||AO R
|o|$|OW
|o|^e$|OW
|o|^es$|OW
|o|ld|OW
|o|st$|OW
|o|^#|OW
|o||AA
|ph||F
|pp||P
$|ps||S
|p||P
|qu||K W
|q||K
|rr||R
$|rh||R
|r||R
|sch||S K
|sh||SH
|sion||ZH AH N
|ss||S
#|s|e|Z
#|s|$|Z
|s||S
|tch||CH
|th||TH
|tion||SH AH N
|tial||SH AH L
|ture|$|CH ER
|tt||T
|t||T
|ur||ER
$:|u|$|UW
|u|^#|UW
|ue||UW
|ui||UW
|u||AH
|vv||V
|v||V
$|wr||R
|wh||W
|w||W
$|x||Z
|x||K S
$|y|#|Y
$:|y|$|AY
|y|$|IY
|y|^e$|AY
|y||IH
|zz||Z
|z||Z
`.trim().split('\n').map((line) => {
  const [before, letters, after, phones] = line.split('|') as [string, string, string, string]
  const pattern = (s: string) => s.replace(/[#^:%$]/g, (c) => ({ '#': '[aeiouy]+', '^': '[bcdfghjklmnpqrstvwxz]', ':': '[bcdfghjklmnpqrstvwxz]*', $: '\u0000' })[c] ?? c).replaceAll('\u0000', '$')
  return { letters, before: new RegExp(before.startsWith('$') ? `^${pattern(before.slice(1))}$` : `${pattern(before)}$`), after: new RegExp(`^${pattern(after)}`), phones: phones.split(' ').filter(Boolean) }
})

/** Say a word from its spelling. */
export const spell = (word: string): string[] => {
  const out: string[] = []
  for (let i = 0; i < word.length;) {
    const rule = RULES.find((r) => word.startsWith(r.letters, i) && r.before.test(word.slice(0, i)) && r.after.test(word.slice(i + r.letters.length)))
    if (rule === undefined) { i++; continue }
    out.push(...rule.phones)
    i += rule.letters.length
  }
  // English mostly stresses the first syllable of short words and the third from the end of long ones.
  const vowels = out.flatMap((p, i) => (Object.hasOwn(VOWELS, p) ? [i] : []))
  if (vowels.length === 0) return out.length > 0 ? ['AH1', ...out] : out
  const weak = (i: number | undefined): boolean => i !== undefined && ['AH', 'ER'].includes(out[i]!) && vowels.length > 1
  const from = Math.max(0, vowels.length - 3)
  const main = vowels.find((v, k) => k >= from && !weak(v)) ?? vowels[0]!
  return out.map((p, i) => (vowels.includes(i) ? `${p}${i === main ? 1 : 0}` : p))
}
