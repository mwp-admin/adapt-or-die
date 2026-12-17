import { box, PhysicsWorld } from './physics/World';

type V3 = [number, number, number];

/** data/rooms/*.json: grey-box geometry plus spawn points. */
export interface RoomData {
  id: string;
  floor: { y: number; size: [number, number] };
  spawn: V3;
  boxes: { pos: V3; size: V3; kind: string }[];
  dummies: V3[];
}

export function buildWorld(room: RoomData): PhysicsWorld {
  const world = new PhysicsWorld();
  world.groundY = room.floor.y;
  for (const b of room.boxes) world.add(box(...b.pos, ...b.size));
  return world;
}
