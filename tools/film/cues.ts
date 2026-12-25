// Prints the film's times for tools/film/score.py.
import * as film from '../../apps/web/src/features/film/scenes.ts';
const {SCENES, LENGTH, CUES, MAP, MAP_BOXES, MAP_WIRES, EXAMPLE} = film;
console.log(JSON.stringify({SCENES, LENGTH, CUES, MAP, MAP_BOXES, MAP_WIRES, EXAMPLE}));
