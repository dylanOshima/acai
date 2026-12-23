import { sfx, ui, camera, material, keyboard } from 'acai-audio'

// Small sounds for screen recordings, one every 0.6 seconds.
export default sfx({ seed: 2, room: 0.1 }, (s) => {
  const kit = [
    ui.click(), ui.click({ weight: 1, brightness: 0.3 }), ui.pop(), ui.pop({ pitch: 700, slide: 0.8 }),
    camera.shutter(), keyboard.key({ switch: 'clicky' }), material.strike({ material: 'glass', size: 0.3 }), material.strike({ material: 'wood' }),
  ]
  kit.forEach((sound, i) => s.at(i * 0.6, sound))
})
