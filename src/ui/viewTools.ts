// Controls over the 3D view for cubes and cuboids: face-on views, zoom, the flat six-face map
// and a readout naming the layers under the pointer. Owned by the big-cube UI work.
import type { Puzzle } from '../engine';
import type { Renderer, ViewName } from '../view/renderer';
import { h } from './dom';

export interface ViewTools {
  readonly el: HTMLElement;
  readonly readout: HTMLElement;
  setPuzzle(puzzle: Puzzle, hasMap: boolean): void;
  setReadout(text: string): void;
}

export function createViewTools(view: Renderer, map: HTMLElement): ViewTools {
  const button = (label: string, title: string, fn: () => void) => {
    const b = h('button', { type: 'button', textContent: label, title, ariaLabel: title });
    b.addEventListener('click', fn);
    return b;
  };
  const face = (name: ViewName, label: string, title: string) => button(label, title, () => view.setView(name));
  const faces = h(
    'div',
    { className: 'tool-group' },
    face('home', '3D', 'Corner view'),
    face('F', 'F', 'Look straight at the front'),
    face('R', 'R', 'Look straight at the right'),
    face('B', 'B', 'Look straight at the back'),
    face('L', 'L', 'Look straight at the left'),
    face('U', 'U', 'Look straight at the top'),
    face('D', 'D', 'Look straight at the bottom'),
  );
  const zoom = h(
    'div',
    { className: 'tool-group' },
    button('+', 'Zoom in (or scroll)', () => view.zoomBy(0.6)),
    button('−', 'Zoom out (or scroll)', () => view.zoomBy(1 / 0.6)),
  );
  const mapToggle = button('Map', 'Show or hide the flat map of all six faces', () => {
    showMap = !(showMap ?? big);
    sync();
  });
  mapToggle.id = 'map-toggle';
  const tools = h('div', { className: 'tool-row' }, faces, zoom, mapToggle);
  const el = h('div', { className: 'view-tools', hidden: true }, tools, map);
  const readout = h('div', { className: 'readout', id: 'layer-readout' });

  /** The person's choice; until they make one, the map shows for puzzles too big to read in 3D. */
  let showMap: boolean | null = null;
  let big = false;
  let available = false;
  const sync = () => {
    const on = available && (showMap ?? big);
    map.classList.toggle('collapsed', !on);
    mapToggle.hidden = !available;
    mapToggle.classList.toggle('active', on);
  };

  return {
    el,
    readout,
    setPuzzle(puzzle, hasMap) {
      available = hasMap;
      big = !!puzzle.def.dims && Math.max(...puzzle.def.dims) > 10;
      el.hidden = !puzzle.def.dims;
      readout.textContent = '';
      sync();
    },
    setReadout(text) {
      readout.textContent = text;
    },
  };
}
