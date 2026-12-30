import { ballRadius, ballDamping, gravity, fixedDelta, fieldLength, fieldWidth } from './config.js';

export const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
export const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
const boxEdge = fieldLength / 2 - 1;
const touch = fieldWidth / 2 - 0.6;

// time은 기본 시간 + 거리 / 속도. 공중 패스는 그 시간에 목표 높이에 도달하도록 찬다.
const profiles = {
  short:       { speed: 21, time: 0.13 },
  oneTwo:      { speed: 22, time: 0.11 },
  driven:      { speed: 29, time: 0.08 },
  through:     { speed: 21, time: 0.18, lead: 5 },
  fastThrough: { speed: 27, time: 0.13, lead: 7 },
  lofted:      { speed: 25, time: 0.48, lead: 6, air: true, bend: 0.24 },
  lob:         { speed: 25, time: 0.42, air: true, bend: 0.38 },
  early:       { speed: 33, time: 0.31, air: true, bend: 0.56 },
  bounce:      { speed: 29, time: 0.10, hop: 2.2, bend: 0.25 },
  groundCross: { speed: 24, time: 0.12, hop: 0.95 },
  lowCross:    { speed: 30, time: 0.11, hop: 3.15 },
};

const crossTypes = ['lob', 'early', 'bounce', 'groundCross', 'lowCross'];
export function isCross(type, p) {
  return crossTypes.includes(type) &&
    (type !== 'lob' || (p.side * p.x > 19 && Math.abs(p.z) > 12));
}

// 패스 선분에 가장 가까운 상대까지의 거리로 가로채기 위험을 판단한다. 
export function laneClearance(a, b, opponents) {
  const dx = b.x - a.x, dz = b.z - a.z;
  let gap = 12;
  for (const p of opponents) {
    const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1);
    if (t <= 0.03 || t >= 1) continue;
    gap = Math.min(gap, Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz));
  }
  return gap;
}

export function chooseReceiver(from, team, opponents, aim) {
  const { type, charge } = aim;
  const cross = isCross(type, from);
  const forward = profiles[type].lead;
  const ax = aim.x || (aim.z ? 0 : from.side);
  const az = aim.z || 0;
  const range = (forward || type === 'lob' ? 14 : type === 'driven' ? 12 : 8) + charge * 38;
  const inputDirection = aim.x || aim.z;
  let best, high = -Infinity, bestAlignment = -1;
  for (const p of team) {
    if (p === from || p.slide > 0) continue;
    const d = distance(from, p) || 0.1;
    const dot = ((p.x - from.x) * ax + (p.z - from.z) * az) / (d * Math.hypot(ax, az));
    const gap = laneClearance(from, p, opponents);
    const alignment = !inputDirection || cross ? 0 : dot >= 0.8 ? 2 : dot >= 0.35 ? 1 : 0;
    const directional = inputDirection ? 17 : 6;
    let score = dot * directional - Math.abs(d - range) * 0.55 + Math.min(3, gap);
    if (type === 'short' || type === 'oneTwo') {
      score -= Math.max(0, d - range - 3) * 0.35;
      if (charge > 0.55) score -= Math.max(0, range - 9 - d) * 0.25;
    }
    if (p.keeper) score -= 6;
    if (forward) score += clamp((p.x - from.x) * from.side, -8, 10) * 0.55 + p.vx * from.side * 0.35;
    if (cross) {
      // 짧은 게이지로 가까운 포스트, 큰 게이지로 반대편을 노린다.
      const post = Math.sign(from.z) * (6 - charge * 15);
      score = -Math.hypot(43 - p.x * from.side, p.z - post) + dot * 3 + (p.line === 3 ? 5 : 0);
    }
    if (alignment > bestAlignment || alignment === bestAlignment && score > high) {
      bestAlignment = alignment;
      high = score;
      best = p;
    }
  }
  return best;
}

export function planPass(from, receiver, ball, type, charge, allowCross = true) {
  const cross = allowCross && isCross(type, from);
  const profile = profiles[type];
  const side = from.side;
  const d = distance(receiver, ball);
  const t = Math.min(1.65, profile.time + d / profile.speed);
  let x = receiver.x + receiver.vx * t * 0.73;
  let z = receiver.z + receiver.vz * t * 0.73;
  if (profile.lead) {
    // 스루 패스는 달리는 동료의 발 앞, 수비 뒷공간을 노린다.
    x = receiver.x + side * clamp(profile.lead * (0.55 + charge) + 0.38 * t * Math.max(0, receiver.vx * side), 2.8, 12);
  }
  if (cross) {
    const run = Math.min(t * 6, 9);
    x = receiver.x + clamp(side * (type === 'early' ? 45 : 43) - receiver.x, -run, run);
    z = receiver.z + clamp(Math.sign(from.z) * (6 - 15 * charge) - receiver.z, -run * 0.7, run * 0.7);
  }
  // 받는 선수가 가속할 시간까지 감안해 너무 먼 지점을 목표로 잡지 않는다.
  const run = Math.hypot(x - receiver.x, z - receiver.z);
  if (run > 0) {
    const arrival = profile.time + Math.hypot(x - ball.x, z - ball.z) / profile.speed;
    const along = (receiver.vx * (x - receiver.x) + receiver.vz * (z - receiver.z)) / run;
    const reachable = Math.max(0.6, arrival * 7.7 - (8.4 - along) ** 2 / 68);
    const factor = Math.min(1, reachable / run);
    x = receiver.x + factor * (x - receiver.x);
    z = receiver.z + factor * (z - receiver.z);
  }
  x = clamp(x, -boxEdge, boxEdge);
  z = clamp(z, -touch, touch);
  const length = Math.max(1, Math.hypot(x - ball.x, z - ball.z));
  const duration = type === 'lob' && cross ? 0.32 + length / 28 : profile.time + length / profile.speed;
  const seconds = clamp(duration / (0.96 + charge * 0.16), 0.24, 2.65);
  const height = cross && profile.air ? 1.45 : ballRadius;
  const turn = (profile.bend || 0) * side * Math.sign(from.z || 1) * Math.min(1, length / 20);
  const steps = Math.round(seconds / fixedDelta);
  // ZA는 첫 바운드 전까지만 휘고 이후에는 접선 방향으로 구른다.
  const bendSteps = profile.hop ? Math.min(steps, Math.round(1.8 * profile.hop / gravity / fixedDelta)) : steps;

  // Rapier의 감쇠와 동일하게 매 스텝 속도를 줄인다. 1m/s로 이동한 거리를
  // 먼저 구해 두면 목표까지 필요한 초기 속도와 회전 시작 각도를 역산할 수 있다.
  let forward = 0, lateral = 0, drop = 0, vy = 0, speed = 1;
  const drag = 1 / (1 + ballDamping * fixedDelta);
  let travel = 0;
  for (let i = 0; i < steps; i++) {
    const step = speed * fixedDelta;
    const angle = turn * Math.min(i / bendSteps, 1);
    forward += Math.cos(angle) * step;
    lateral += Math.sin(angle) * step;
    travel += step;
    drop += (vy + gravity * fixedDelta / 2) * fixedDelta;
    vy = (vy + gravity * fixedDelta) * drag;
    speed *= drag;
  }
  const angle = Math.atan2(z - ball.z, x - ball.x) - Math.atan2(lateral, forward);
  // 지면 마찰로 땅볼이 수신자 앞에서 멈추지 않도록 주행 시간에 비례해 보정한다.
  const rolling = Math.max(0, seconds - 2 * (profile.hop || 0) / gravity);
  const pace = clamp(length / Math.hypot(forward, lateral) + (profile.air ? 0 : 2.6 * rolling), 5, 40);
  return {
    type, receiver, x, z, steps, bendSteps, turn: turn / bendSteps, cross, air: !!profile.air,
    velocity: {
      x: Math.cos(angle) * pace, z: Math.sin(angle) * pace,
      y: profile.air ? (drop + height - ball.y) / travel : (profile.hop || 0),
    },
  };
}

export function launchPass(body, plan) {
  const v = plan.velocity;
  body.setLinvel(v, true);
  // 땅볼은 시작부터 굴러가게 해서 잔디 마찰로 갑자기 속도가 줄지 않게 한다.
  body.setAngvel(plan.air ? { x: 0, y: -plan.turn / fixedDelta, z: 0 }
    : { x: v.z / ballRadius, y: 0, z: -v.x / ballRadius }, true);
}

export function advancePass(body, flight) {
  if (!flight.turn || flight.age > flight.bendSteps) return;
  const v = body.linvel();
  const c = Math.cos(flight.turn), s = Math.sin(flight.turn);
  body.setLinvel({ x: v.x * c - v.z * s, y: v.y, z: v.z * c + v.x * s }, true);
}

// 땅볼은 수비수보다 먼저 공을 만날 수 있는 지점으로 마중 나간다.
// 공을 끌어당기지 않고 선수의 달릴 방향만 조금씩 수정한다.
export function receptionPoint(p, flight, ball, velocity) {
  const left = flight.steps - flight.age;
  if (flight.air && (ball.y > 1.75 || velocity.y > 1.1)) return flight;
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed < 1 || left < -5) return ball;
  const lead = flight.cross || profiles[flight.type].lead;
  const earliest = lead ? left - 7 : left - 15;
  const until = clamp(left + 10, 4, 100);
  for (let i = Math.max(2, earliest); i <= until; i += 2) {
    const t = i * fixedDelta;
    const travel = (1 - Math.exp(-ballDamping * t)) / ballDamping;
    const time = Math.max(0, travel - (flight.air ? 0 : 2.6 * t * t / speed));
    const x = ball.x + velocity.x * time;
    const z = ball.z + velocity.z * time;
    if (Math.hypot(x - p.x, z - p.z) <= 0.52 + 7.5 * t) return { x, z };
  }
  return left > 8 ? flight : ball;
}
