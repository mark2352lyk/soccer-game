import { ballRadius, fieldLength, fieldWidth, lineWidth, penaltyDepth, penaltyWidth } from './config.js';
import { getScoringTeam } from './field.js';

const halfLength = fieldLength / 2;
const halfWidth = fieldWidth / 2;
const clearance = lineWidth / 2 + ballRadius;

// 선 바깥쪽 경계에서 공의 반지름만큼 더 멀리 가야 공 전체가 경기장을 벗어난다.
function crossedLine(before, after, axis, edge) {
  const side = Math.sign(after[axis]);
  const limit = edge + clearance;
  const start = before[axis] * side;
  const end = after[axis] * side;
  if (start > limit || end <= limit) return null;
  return { side, t: (limit - start) / (end - start) };
}

export function getRestart(before, after, lastSide) {
  if (lastSide !== 1 && lastSide !== -1) return null;
  const goalLine = crossedLine(before, after, 'x', halfLength);
  const touchline = crossedLine(before, after, 'z', halfWidth);
  if (!goalLine && !touchline) return null;

  // 코너 근처를 대각선으로 넘으면 프레임 끝의 좌표가 아니라 처음 벗어난 선을 사용한다.
  if (touchline && (!goalLine || touchline.t < goalLine.t)) {
    const x = before.x + (after.x - before.x) * touchline.t;
    return {
      type: 'throwIn',
      side: -lastSide,
      x: Math.max(-halfLength + 0.5, Math.min(halfLength - 0.5, x)),
      z: touchline.side * halfWidth,
    };
  }

  if (getScoringTeam(before, after)) return null;
  const z = before.z + (after.z - before.z) * goalLine.t;
  const defendingSide = -goalLine.side;
  if (lastSide === defendingSide) {
    return {
      type: 'corner',
      side: goalLine.side,
      x: goalLine.side * (halfLength - 0.2),
      z: (Math.sign(z) || 1) * (halfWidth - 0.2),
    };
  }

  return {
    type: 'goalKick',
    side: defendingSide,
    x: goalLine.side * (halfLength - 3),
    z: Math.max(-3.5, Math.min(3.5, z)),
  };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clampField = (value, edge) => Math.max(-edge + 0.6, Math.min(edge - 0.6, value));

export function restartLineup(info, attacking, defending) {
  const { type, side, x, z } = info;
  const flank = Math.sign(z) || 1;
  const positions = new Map();
  const targets = [];
  const rivals = new Set(defending);
  const lineup = [...attacking, ...defending];
  const keep = attacking.find(p => p.keeper);
  const opponentKeeper = defending.find(p => p.keeper);
  const goalKick = type === 'goalKick';
  const corner = type === 'corner';
  const margin = corner ? 9.35 : 2.2;
  const ownEnd = -side;

  function nearest(team, spot, players = () => true) {
    let closest, gap = Infinity;
    for (const p of team) {
      if (p.keeper || positions.has(p) || !players(p)) continue;
      const d = distance(p, spot);
      if (d < gap) {
        closest = p;
        gap = d;
      }
    }
    return closest;
  }

  function isValid(p, spot) {
    if (rivals.has(p)) {
      if (!goalKick && distance(info, spot) < margin) return false;
      if (goalKick && spot.x * ownEnd > halfLength - penaltyDepth - 0.35 &&
          Math.abs(spot.z) < penaltyWidth / 2 + 0.35) return false;
    }
    return Array.from(positions.values()).every(other => distance(other, spot) >= 1);
  }

  // 배치 지점이 겹치면 주변에서 가장 가까운 빈 자리를 찾는다.
  function put(p, px, pz, outside = false) {
    if (!p) return;
    let spot = { x: px, z: pz };
    if (!outside) {
      spot = { x: clampField(px, halfLength), z: clampField(pz, halfWidth) };
      if (rivals.has(p) && goalKick && spot.x * ownEnd > halfLength - penaltyDepth - 0.35 &&
          Math.abs(spot.z) < penaltyWidth / 2 + 0.35) {
        const outsideDepth = ownEnd * (halfLength - penaltyDepth - 0.5);
        const outsideWidth = (Math.sign(pz) || flank) * (penaltyWidth / 2 + 0.5);
        if (Math.abs(spot.x - outsideDepth) <= Math.abs(spot.z - outsideWidth)) spot.x = outsideDepth;
        else spot.z = outsideWidth;
      } else if (rivals.has(p) && !goalKick && distance(info, spot) < margin) {
        const inwardX = corner ? -side : Math.sign(spot.x - x);
        const inwardZ = -flank;
        const length = Math.hypot(inwardX, inwardZ);
        spot.x = clampField(x + inwardX / length * (margin + 0.2), halfLength);
        spot.z = clampField(z + inwardZ / length * (margin + 0.2), halfWidth);
      }
      if (!isValid(p, spot)) {
        const center = spot;
        search: for (let ring = 1; ring <= 12; ring++) {
          for (let i = 0; i < 12; i++) {
            const angle = i * Math.PI / 6;
            const candidate = {
              x: clampField(center.x + ring * Math.cos(angle), halfLength),
              z: clampField(center.z + ring * Math.sin(angle), halfWidth),
            };
            if (isValid(p, candidate)) {
              spot = candidate;
              break search;
            }
          }
        }
      }
    }
    const length = distance(spot, info);
    positions.set(p, {
      ...spot,
      dx: length ? (x - spot.x) / length : p.side,
      dz: length ? (z - spot.z) / length : 0,
    });
  }

  function addTarget(px, pz, filter) {
    const p = nearest(attacking, { x: px, z: pz }, filter) ?? nearest(attacking, { x: px, z: pz });
    put(p, px, pz);
    if (p) targets.push(p);
  }

  const taker = goalKick ? keep : nearest(attacking, info);
  if (goalKick) {
    put(taker, x - side * 0.9, z);
    addTarget(x + side * 9, -9, p => p.line === 1);
    addTarget(x + side * 9, 9, p => p.line === 1);
  } else if (corner) {
    put(taker, side * (halfLength + 0.55), flank * (halfWidth + 0.55), true);
    addTarget(side * (halfLength - 8), flank * (halfWidth - 6));
    addTarget(side * 44, flank * 3.5, p => p.line >= 2);
    addTarget(side * 42, -flank * 6, p => p.line >= 2);
    put(opponentKeeper, side * (halfLength - 1.8), flank * 0.8);
    const marks = [[side * 41.8, flank * (halfWidth - 5)], [side * 45.2, flank * 2.6], [side * 43.3, -flank * 5.1]];
    for (const [mx, mz] of marks) put(nearest(defending, { x: mx, z: mz }), mx, mz);
  } else {
    put(taker, x, flank * (halfWidth + 0.65), true);
    const along = Math.abs(x + side * 13) > halfLength - 0.6 ? -side : side;
    addTarget(x + along * 3.2, z - flank * 5.1);
    addTarget(x + along * 10.8, z - flank * 8.7);
  }

  for (const p of lineup) {
    if (!positions.has(p)) put(p, p.x, p.z);
  }
  return { taker, targets, positions };
}
