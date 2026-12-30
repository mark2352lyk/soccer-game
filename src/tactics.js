import { fieldLength, fieldWidth, fixedDelta } from './config.js';
import { clamp, distance, laneClearance } from './passing.js';

const end = fieldLength / 2;
export function nearest(team, point, exclude) {
  let best, min = Infinity;
  for (const p of team) {
    if (p === exclude || p.keeper) continue;
    const score = distance(p, point) + p.recovery * 0.18;
    if (score < min) { min = score; best = p; }
  }
  return best;
}

function canDefend(p) {
  return !p.keeper && !p.recovery && !p.slide && !p.lunge;
}

export function switchOrder(team, selected, target, aim) {
  const direction = Math.hypot(aim.x, aim.z);
  if (!direction) {
    return team.filter(canDefend).sort((a, b) => distance(a, target) - distance(b, target));
  }
  const candidates = [];
  for (const p of team) {
    if (p === selected || !canDefend(p)) continue;
    const d = distance(selected, p) || 1;
    const cosine = ((p.x - selected.x) * aim.x + (p.z - selected.z) * aim.z) / (d * direction);
    if (cosine >= 0.48) candidates.push({ p, cost: d + 19 * (1 - cosine) });
  }
  return candidates.sort((a, b) => a.cost - b.cost).map(item => item.p);
}

export function defensiveRoles(team, ball, velocity, owner, flight, selected, current) {
  const goal = { x: -team[0].side * end, z: 0 };
  const point = flight?.kind === 'pass' && flight.cross
    ? { x: flight.x, z: flight.z }
    : { x: ball.x + velocity.x * 0.18, z: ball.z + velocity.z * 0.18 };
  const depth = distance(ball, goal);
  const inward = owner ? Math.min(3.7, depth * 0.24) : 0;
  const goalDistance = distance(point, goal) || 1;
  const target = {
    x: point.x + inward * (goal.x - point.x) / goalDistance,
    z: point.z + inward * (goal.z - point.z) / goalDistance,
  };
  function cost(p) {
    const d = distance(p, target);
    const forecast = (p.vx * (target.x - p.x) + p.vz * (target.z - p.z)) / (d || 1);
    const behind = owner && (p.x - ball.x) * p.side > 0.9;
    return d - 0.12 * forecast + (behind ? 4.5 : 0) - (p === current ? 1.1 : 0);
  }
  const choices = team.filter(p => p !== selected && canDefend(p)).sort((a, b) => cost(a) - cost(b));
  return { press: choices[0], cover: choices[1], point, goal, depth };
}

export function coverLane(p, role, ball, attackers) {
  const { point, goal } = role;
  const inBox = role.depth < 27;
  let runner, danger = Infinity;
  for (const candidate of attackers) {
    if (candidate.keeper || distance(candidate, ball) < 3.5) continue;
    const d = distance(candidate, p);
    const score = d + distance(candidate, goal) * 0.45;
    if (d < (inBox ? 17 : 13) && score < danger) {
      danger = score;
      runner = candidate;
    }
  }
  const cover = inBox ? 4 : 5.5;
  const len = distance(point, goal) || 1;
  const weight = runner ? (inBox ? 0.71 : 0.48) : 0;
  const x = point.x + (goal.x - point.x) * cover / len;
  const z = point.z - point.z * cover / len;
  const markX = runner ? runner.x - p.side * 1.65 : x;
  const markZ = runner ? runner.z + (ball.z - runner.z) * 0.12 : z;
  steer(p, clamp(x + (markX - x) * weight, -50, 50), z + (markZ - z) * weight, 6.9);
}

// 가속도를 제한해 패스가 바뀌어도 NPC가 한 프레임에 방향을 바꾸지 않는다.
export function steer(p, x, z, speed) {
  const dx = x - p.x, dz = z - p.z;
  const scale = Math.min(5, speed / (Math.hypot(dx, dz) || 1));
  const ax = dx * scale - p.intentX, az = dz * scale - p.intentZ;
  const k = Math.min(1, 34 * fixedDelta / (Math.hypot(ax, az) || 1));
  p.vx = p.intentX + ax * k;
  p.vz = p.intentZ + az * k;
}

export function support(p, ball, attacking, opponents) {
  const side = p.side;
  const bx = clamp(ball.x * side, -end, end);
  const width = fieldWidth / 2 - 2;
  const wing = Math.abs(p.baseZ) >= 20;
  const line = p.line;
  // 라인 전체가 볼 쪽으로 이동하되 먼 쪽 윙은 폭을 남긴다.
  let x = p.baseX + bx * 0.62 + (attacking ? 9 : 3);
  let z = p.baseZ * side + ball.z * 0.28;
  if (attacking) {
    if (line === 1) x += wing ? 8 : 0;
    if (line === 2) x += p.number === 6 ? 0 : 5;
    if (line === 3) {
      x = bx * 0.65 + (wing ? 13 : 17);
      if (bx > 21) {
        const inward = clamp((bx - 21) / 16, 0, 1);
        const opposite = ball.z * p.baseZ * side < 0;
        if (!wing || opposite) {
          x += inward * (wing ? 5 : 7);
          z += ((wing ? Math.sign(p.baseZ) * side * 6 : -ball.z * 0.07) - z) * inward;
        }
      }
    }
    if (p.run > 0) x = Math.max(x, side * p.x + 9);
  } else {
    x = [0, -22, -10, 2][line] + bx * 0.72 + (p.number === 6 ? -3 : 0);
    z = p.baseZ * side * 0.76 + ball.z * 0.37;
    if (line === 1) {
      // 수비 라인 근처에서 침투하는 공격수를 골문 쪽에서 따라간다.
      const runner = nearest(opponents, { x: side * x, z });
      if (distance(runner, { x: side * x, z }) < 10 && runner.x * side < bx + 4) {
        x = x * 0.45 + (runner.x * side - 3) * 0.55;
        z += (runner.z - z) * 0.50;
      }
    }
  }
  x = side * clamp(x, -46, 47);
  z = clamp(z, -width, width);
  // 패스할 공간을 남기고 볼 소유자와 같은 자리에 멈추지 않는다.
  const d = Math.hypot(x - ball.x, z - ball.z);
  if (attacking && d < 6) z += (6 - d) * (p.baseZ * side >= 0 ? 1 : -1);
  steer(p, x, clamp(z, -width, width), p.run || (line === 3 && attacking) ? 7.6 : 6.6);
}

export function keeperMove(p, ball, v, rush, flight) {
  const side = p.side;
  const depth = end + side * ball.x;
  const shooting = flight?.kind === 'shot' && v.x * side < -6;
  const source = shooting ? flight.origin : ball;
  const sourceDepth = end + side * source.x;
  const stepOut = rush || (!flight && depth < 9 && Math.abs(ball.z) < 7);
  let x = -side * (end - clamp(1.1 + sourceDepth * 0.048, 1.2, 4));
  let z = clamp(source.z * 5 / Math.max(sourceDepth, 7), -2.8, 2.8);
  if (stepOut) {
    x = -side * (end - clamp(depth - 1, 1, 15));
    z = clamp(ball.z, -12, 12);
  }
  const react = flight?.crossFinish ? 6 : sourceDepth > 14 ? 12 : 10;
  if (shooting && depth > 0 && flight.age >= react) {
    const time = (p.x - ball.x) / v.x;
    const reach = ball.z + time * v.z;
    if (time > 0 && time < 0.85 && Math.abs(reach) < 6) {
      x = p.x;
      z = reach;
      if (time < 0.25 && !p.dive && !p.recovery && Math.abs(z - p.z) > 0.63) {
        p.dive = 32;
        p.diveSign = side * Math.sign(z - p.z);
        p.dx = side;
        p.dz = 0;
      }
    }
  }
  if (p.dive) {
    p.vx = 0;
    p.vz = p.dive > 15 ? p.diveSign * side * 5.8 : 0;
  } else steer(p, x, z, stepOut ? 7.3 : 5.1);
}

// 볼 소유자 한 명 앞에서 슈팅 길을 막고, 앞발에서 공이 멀어지면 태클하러 들어간다.
export function contain(p, owner, ball, held, role, committing) {
  const goalX = -p.side * end;
  const gx = goalX - ball.x, gz = -ball.z;
  const goalDistance = Math.hypot(gx, gz) || 1;
  const front = (p.x - owner.x) * gx + (p.z - owner.z) * gz > -goalDistance * 0.28;
  const exposed = distance(owner, ball) > 1.14;
  const slow = Math.hypot(owner.vx, owner.vz) < 4.2;
  const urgent = role.depth < 24;
  const closeDown = held >= 14 && (committing || exposed || (slow && held >= 36) || urgent);
  const gap = closeDown ? (front ? 0.76 : 1.1) : 1.95;
  const lead = distance(p, ball) > 3.5 ? 0.16 : 0.08;
  steer(p, ball.x + lead * owner.vx + gx / goalDistance * gap,
    ball.z + lead * owner.vz + gz / goalDistance * gap, closeDown ? 7.35 : 6.85);
}

// 상대 볼 소유자의 판단. 골문 거리와 각도, 가까운 압박, 패스 길과 받는 선수의 여유를 비교한다.
export function decide(p, team, defenders, elapsed, random) {
  const side = p.side;
  const goal = { x: side * end, z: 0 };
  const dist = distance(p, goal);
  const space = distance(p, nearest(defenders, p));
  const wide = Math.abs(p.z) > 14;
  if (!wide && dist < 25 && (dist < 16 || space < 3 || random() < 0.36)) {
    const keeper = defenders[0];
    const far = Math.abs(keeper.z) > 0.6 ? -Math.sign(keeper.z) : (random() < 0.5 ? -1 : 1);
    const type = dist < 11 ? 'low' : (dist > 16 && random() < 0.45 ? 'finesse' : 'normal');
    return { shot: { type, x: side, z: random() < 0.8 ? far : -far, charge: 0.4 + random() * 0.23 } };
  }
  const cross = wide && side * p.x > 28;
  let receiver, best = -Infinity, open;
  for (const mate of team) {
    if (mate === p || mate.keeper || mate.recovery) continue;
    const d = distance(p, mate);
    if (d < 4 || d > 44) continue;
    const gain = (mate.x - p.x) * side;
    const lane = laneClearance(p, mate, defenders);
    const room = Math.min(9, distance(mate, nearest(defenders, mate)));
    const score = cross
      ? -distance(mate, { x: side * 43, z: 0 }) + 0.4 * room
      : clamp(gain, -12, 18) * 0.54 + room * 0.85 - d * 0.21
        - Math.max(0, 2.8 - lane) * 4 - Math.abs(mate.z) * 0.04 + random() * 3.5;
    if (score > best) { best = score; receiver = mate; open = lane; }
  }
  if (!receiver) return null;
  if (cross && best > -14) {
    return { receiver, type: random() < 0.7 ? 'lob' : 'bounce', charge: 0.53 };
  }
  const pressured = space < 3.6 || elapsed > 145;
  if (!p.keeper && !pressured && (best < 5 || elapsed < 45 || random() < 0.47)) return null;
  if (!p.keeper && best < -3 && !pressured) return null;
  const forward = side * (receiver.x - p.x) > 5 && receiver.line === 3;
  let type = distance(p, receiver) > 17 ? 'driven' : 'short';
  if (forward && random() < 0.66) type = open < 2.2 ? 'lofted' : 'through';
  else if (open < 1.5 && distance(p, receiver) > 13) type = 'lob';
  return { type, receiver, charge: 0.24 + random() * 0.47 };
}

export function carry(p, defenders) {
  const def = nearest(defenders, p);
  const dx = (def.x - p.x) * p.side;
  const dodge = dx > -0.5 && dx < 7 && Math.abs(def.z - p.z) < 4;
  const lane = dodge ? (p.z > def.z ? 5 : -5) : 0;
  steer(p, p.side * 49, clamp(p.z * 0.72 + lane, -29, 29), dodge ? 6.4 : 7.1);
}
