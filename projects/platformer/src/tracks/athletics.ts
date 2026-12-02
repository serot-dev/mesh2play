// Mesh2Play — developed by Serot.Dev — MIT License
// Athletics track. Besides hurdles and water pits it has one stretch made for each body, where the
// other two go a slower way (over sand, half speed):
// - the grandstand: a tunnel one tile high under it, which only the short runner fits through;
// - the crate wall: the heavy runner breaks through it and runs under a bridge;
// - the long-jump pit: a walkway four tiles up, which only the tall runner reaches.
import { TrackSketch, type TrackData } from '../rules/track';

const W = 210;
const H = 12;
const GROUND = 10; // first ground row: runners stand on row 9
const RUN = GROUND - 1;

const s = new TrackSketch(W, H).fill(0, GROUND, W - 1, H - 1, '#');

// Start, first hurdles and a water pit.
s.put(10, RUN, 'S');
for (const x of [18, 24, 30]) s.put(x, RUN, 'h');
s.fill(36, GROUND, 39, H - 1, '~');
s.put(46, RUN, 'C');

// The grandstand (short runner): a block resting one tile above the track, sand on top. The
// others climb the step and cross the sand.
s.fill(58, 6, 69, 8, '#');
s.fill(58, 5, 69, 5, 's');
s.fill(52, 7, 55, 7, '=');
s.put(84, RUN, 'C');

// The crate wall (heavy runner): it breaks through and runs under the bridge. The others climb
// the step and cross the bridge, covered in sand.
s.fill(96, 6, 97, RUN, 'b');
s.fill(95, 5, 116, 5, 's');
s.fill(90, 7, 93, 7, '=');
s.put(121, RUN, 'C');

// Hurdles and a second pit.
for (const x of [124]) s.fill(x, GROUND - 2, x, RUN, 'h');
s.fill(130, GROUND, 133, H - 1, '~');

// The long-jump pit (tall runner): a long stretch of sand with a walkway four tiles up, which
// only the tall runner reaches.
s.fill(142, GROUND, 159, GROUND, 's');
s.fill(140, 6, 161, 6, '=');
s.put(170, RUN, 'C');

// Last hurdles and the finish.
for (const x of [178, 184]) s.fill(x, GROUND - 2, x, RUN, 'h');
s.put(198, RUN, 'F');

export const ATHLETICS: TrackData = {
  id: 'athletics',
  name: { en: 'Athletics track', es: 'Pista de atletismo' },
  rows: s.rows(),
};
