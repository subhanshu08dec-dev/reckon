export type SceneId = 'fire' | 'sea' | 'rain' | 'nature' | 'night' | 'calm';
/** The places of the Relax page. Each has a sound in public/sounds, a symbol in ui/icons.ts and a picture in ui/scenes.ts. */
export const SCENES: { id: SceneId; name: string; about: string }[] = [
  { id: 'fire', name: 'Campfire', about: 'Soft crackling wood' },
  { id: 'sea', name: 'Sea', about: 'Waves and gulls' },
  { id: 'rain', name: 'Rain', about: 'Steady, gentle rain' },
  { id: 'nature', name: 'Nature', about: 'A stream and birds' },
  { id: 'night', name: 'Night', about: 'Crickets and an owl' },
  { id: 'calm', name: 'Calm', about: 'Slow, warm tones' },
];
export const isScene = (x: unknown): x is SceneId => SCENES.some((s) => s.id === x);
/** 75 seconds → 1:15 */
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.ceil(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
};
