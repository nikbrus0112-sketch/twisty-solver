// App entry. Owned by Stage 2 (plan/stage2.md); placeholder until the viewer lands.
import { makeShape } from './engine';

const p = makeShape('cube-3');
document.querySelector('#app')!.textContent = `Engine ready: ${p.def.label}, ${p.stickers.length} stickers.`;
