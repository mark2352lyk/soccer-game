import RAPIER from '@dimforge/rapier3d-compat';
import { fixedDelta, gravity } from './config.js';

export async function createWorld() {
  await RAPIER.init();
  const world = new RAPIER.World({
    x: 0,
    y: -gravity,
    z: 0,
  });
  
  world.timestep = fixedDelta;
  return world;
}
