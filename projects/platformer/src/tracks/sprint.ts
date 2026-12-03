// Mesh2Play — developed by Serot.Dev — MIT License
// A short circuit (about 30 s) with a bit of everything, for the tests: the network tests and the
// browser check race on it instead of a full two-minute circuit. It is not offered in the game.
import { Course } from './course';

export const SPRINT = new Course(260)
  .start()
  .run(6)
  .obstacles(3, 6)
  .boxes()
  .pit(4)
  .coins(3)
  .checkpoint()
  .crates(16)
  .run(4)
  .boxes()
  .spring()
  .tunnel(12)
  .run(4)
  .checkpoint()
  .walkway(14)
  .run(4)
  .boxes()
  .run(8)
  .finish()
  .done('sprint', { en: 'Sprint', es: 'Sprint' });
