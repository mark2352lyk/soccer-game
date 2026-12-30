import * as THREE from 'three';
import { playerHeight, fixedDelta } from './config.js';
import { createPlayer } from './player.js';

// 4-3-3. 골키퍼부터 수비, 미드필더, 공격수 순서로 자기 진영의 기준점을 둔다.
const formation = [
  [1, 0, -49.5, 0],
  [3, 1, -31, -22], [4, 1, -33, -7], [5, 1, -33, 7], [2, 1, -31, 22],
  [8, 2, -15, -13], [6, 2, -20, 0], [10, 2, -15, 13],
  [11, 3, -4, -24], [9, 3, -10, 0], [7, 3, -4, 24],
];

const brick = new THREE.BoxGeometry();
const head = new THREE.SphereGeometry(0.163, 10, 8);
const colors = new Map();
function paint(color) {
  if (!colors.has(color)) colors.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.88 }));
  return colors.get(color);
}

function makeKit(side, number) {
  const keeper = number === 1;
  const shirt = keeper ? (side === 1 ? 0xffca18 : 0x18e2b4) : (side === 1 ? 0xf42132 : 0x165aff);
  const shorts = side === 1 && !keeper ? 0xffffff : 0x13254a;
  const skin = [0xffc797, 0xae653d, 0x824829, 0xe8a276][(number + side) % 4];
  const model = new THREE.Group();
  const torso = new THREE.Group();
  model.add(torso);
  function box(parent, color, w, h, d, x, y, z) {
    const mesh = new THREE.Mesh(brick, paint(color));
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    parent.add(mesh);
  }
  box(torso, shirt, 0.48, 0.58, 0.31, 0, 0.31, 0);
  box(torso, shorts, 0.45, 0.18, 0.31, 0, -0.045, 0);
  box(torso, 0xffffff, 0.18, 0.045, 0.32, 0, 0.555, 0);
  const face = new THREE.Mesh(head, paint(skin));
  face.position.set(0, 0.736, 0.025);
  torso.add(face);
  box(torso, 0x2c1d1a, 0.278, 0.11, 0.26, 0, 0.834, 0);
  const legs = [], arms = [];
  for (const sign of [-1, 1]) {
    const leg = new THREE.Group(), arm = new THREE.Group();
    torso.add(leg, arm);
    leg.position.set(sign * 0.126, -0.04, 0);
    arm.position.set(sign * 0.30, 0.48, 0);
    box(leg, shorts, 0.19, 0.26, 0.23, 0, -0.12, 0);
    box(leg, skin, 0.14, 0.19, 0.15, 0, -0.328, 0);
    box(leg, shirt, 0.136, 0.34, 0.155, 0, -0.59, 0);
    box(leg, 0x182034, 0.158, 0.105, 0.28, 0, -0.803, 0.05);
    box(arm, shirt, 0.15, 0.23, 0.205, 0, -0.03, 0);
    box(arm, keeper ? 0xf3f6ff : skin, 0.122, 0.43, 0.14, 0, -0.36, 0.06);
    legs.push(leg);
    arms.push(arm);
  }
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.49, 16),
    new THREE.MeshBasicMaterial({ color: 0x0b1716, transparent: true, opacity: 0.33, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -playerHeight / 2 + 0.019;
  model.add(shadow);
  return { model, torso, legs, arms };
}

export function createSquads(scene, world) {
  const players = [];
  for (const side of [1, -1]) {
    for (const [number, line, baseX, baseZ] of formation) {
      const kit = makeKit(side, number);
      const { player, playerBody } = createPlayer(scene, world, kit.model);
      players.push({ side, number, line, baseX, baseZ, keeper: line === 0, kit, player, body: playerBody });
    }
  }
  const marker = new THREE.Mesh(new THREE.ConeGeometry(0.33, 0.5, 4),
    new THREE.MeshBasicMaterial({ color: 0xffef4d }));
  marker.rotation.z = Math.PI;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.84, 0.94, 40),
    new THREE.MeshBasicMaterial({ color: 0xfff8bf }));
  ring.rotation.x = -Math.PI / 2;
  const targetRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.02, 40),
    new THREE.MeshBasicMaterial({ color: 0x96ffeb, transparent: true, opacity: 0.85 }));
  targetRing.rotation.x = -Math.PI / 2;
  scene.add(marker, ring, targetRing);

  function reset(side) {
    for (const p of players) {
      const kickoff = p.side === side && p.number === 9;
      const inside = p.side === side && (p.number === 8 || p.number === 10);
      const x = (kickoff ? -0.85 : inside ? -6 : p.side !== side && p.line === 3 ? -13 : p.baseX) * p.side;
      const z = (inside ? Math.sign(p.baseZ) * 9 : p.baseZ) * p.side;
      Object.assign(p, {
        x, z, vx: 0, vz: 0, intentX: 0, intentZ: 0, stride: 0, dx: p.side, dz: 0, yaw: p.side * Math.PI / 2,
        recovery: 0, slide: 0, lunge: 0, tackleWait: 0, run: 0, dive: 0, jump: 0, kick: 0, throwing: 0,
      });
      p.body.setTranslation({ x, y: playerHeight / 2, z }, true);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  function sync(selected, target, timing = false) {
    for (const p of players) {
      p.player.position.copy(p.body.translation());
      const { torso, legs, arms } = p.kit;
      const stride = Math.sin(p.stride) * Math.min(1, Math.hypot(p.vx, p.vz) / 6);
      const slide = p.slide > 0;
      const dive = Math.sin(Math.PI * p.dive / 32);
      torso.rotation.set(slide ? -1.12 : 0, p.yaw, dive * p.diveSign || 0, 'YXZ');
      torso.position.y = slide ? -0.53 : dive * 0.2 + 0.4 * Math.sin(Math.PI * p.jump / 24);
      for (let i = 0; i < 2; i++) {
        const phase = i ? stride : -stride;
        legs[i].rotation.x = i && p.kick ? -1.1 * p.kick / 12 : phase * 0.67;
        arms[i].rotation.x = -phase * 0.64;
        arms[i].rotation.z = (i ? 1 : -1) * (0.17 + dive * 1.95);
        if (p.throwing) arms[i].rotation.x = -2.6 * p.throwing / 17;
      }
    }
    const pos = selected.player.position;
    marker.visible = !timing;
    marker.position.set(pos.x, 2.38, pos.z);
    ring.position.set(pos.x, 0.028, pos.z);
    targetRing.visible = !!target;
    if (target) targetRing.position.set(target.player.position.x, 0.028, target.player.position.z);
  }
  return { players, reset, sync };
}

// 속도로 움직이는 선수들은 서로 밀어내지 않으므로 다음 프레임의 겹침을 미리 막는다.
export function moveSquads(players, ball) {
  // 밀려난 속도가 다음 프레임의 달리기 방향을 바꾸지 않게 분리한다.
  for (const p of players) {
    p.intentX = p.vx;
    p.intentZ = p.vz;
    const speed = Math.hypot(p.vx, p.vz);
    if (speed > 0.2 && !p.dive) { p.dx = p.vx / speed; p.dz = p.vz / speed; }
  }
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      const x = a.x - b.x, z = a.z - b.z;
      if (Math.abs(x) > 1.3 || Math.abs(z) > 1.3) continue;
      const d = Math.hypot(x, z);
      const nx = d ? x / d : 1, nz = d ? z / d : 0;
      const closing = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      const push = Math.min(6, (closing + (0.81 - d) / fixedDelta) * 0.5);
      if (push <= 0) continue;
      a.vx += nx * push; a.vz += nz * push;
      b.vx -= nx * push; b.vz -= nz * push;
    }
  }
  for (const p of players) {
    const speed = Math.hypot(p.vx, p.vz);
    // 서 있는 선수는 공 쪽을 보고, 이동 방향이 바뀌어도 몸이 한 프레임에 돌아가지 않는다.
    const ballDistance = Math.hypot(ball.x - p.x, ball.z - p.z);
    const watchBall = speed < 0.45 && ballDistance > 1.2 && ballDistance < 23 && !p.dive && !p.slide && !p.lunge;
    const facing = watchBall ? Math.atan2(ball.x - p.x, ball.z - p.z) : Math.atan2(p.dx, p.dz);
    const turn = Math.atan2(Math.sin(facing - p.yaw), Math.cos(facing - p.yaw));
    p.yaw += THREE.MathUtils.clamp(turn, -11 * fixedDelta, 11 * fixedDelta);
    p.stride += speed * fixedDelta * 2.8;
    p.body.setLinvel({ x: p.vx, y: 0, z: p.vz }, true);
  }
}
