// Mute button and volume slider, placed beside Scramble and Reset.
import type { Sound } from '../view/sound';
import { h } from './dom';
import './sound.css';

const SPEAKER = '<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/>';
const WAVES = '<path d="M16.5 9a4 4 0 0 1 0 6"/><path d="M19 6.5a8 8 0 0 1 0 11"/>';
const CROSS = '<path d="M16 9.5l5 5M21 9.5l-5 5"/>';

export function createSoundControls(sound: Sound): HTMLElement {
  const btn = h('button', { type: 'button', id: 'sound-mute' });
  const slider = h('input', { type: 'range', min: '0', max: '100', step: '5', id: 'sound-volume', ariaLabel: 'Sound volume' });
  const sync = () => {
    const off = sound.muted || sound.volume === 0;
    btn.innerHTML = `<svg class="icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SPEAKER}${off ? CROSS : WAVES}</svg>`;
    btn.title = btn.ariaLabel = off ? 'Turn sound on' : 'Mute sound';
    slider.value = String(Math.round(sound.volume * 100));
  };
  btn.addEventListener('click', () => {
    if (sound.muted || sound.volume === 0) sound.set({ muted: false, volume: sound.volume || 0.6 });
    else sound.set({ muted: true });
    sync();
  });
  slider.addEventListener('input', () => {
    sound.set({ volume: Number(slider.value) / 100, muted: false });
    sync();
  });
  // Let go of focus so Space and the arrows keep driving playback.
  slider.addEventListener('change', () => {
    slider.blur();
    sound.turn();
  });
  sync();
  return h('div', { className: 'sound-controls' }, btn, slider);
}
