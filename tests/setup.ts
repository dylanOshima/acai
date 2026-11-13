import { OfflineAudioContext } from 'node-web-audio-api';

// Expose Web Audio globals to Vitest (Node has none). jsdom is opt-in per test file.
const g = globalThis as Record<string, unknown>;
if (!g.OfflineAudioContext) g.OfflineAudioContext = OfflineAudioContext;
