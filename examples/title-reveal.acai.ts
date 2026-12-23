import { sfx, motion, bell } from 'acai-audio'

// Tension builds, lands on the title, and leaves a sparkle.
export default sfx({ seed: 4, room: 0.45 }, (s) => {
  const build = s.at(0, motion.riser({ duration: 1.8 }), { level: -4 })
  s.at(build.end - 0.5, motion.whoosh({ direction: 'in', duration: 0.55 }), { level: -3 })
  s.at(build.end, motion.impact({ size: 0.7, punch: 0.7 }))
  s.at(build.end + 0.35, bell.chime({ mood: 'sparkle' }), { level: -9 })
})
