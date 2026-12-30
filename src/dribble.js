import {
  ballRadius,
  gravity,
  playerWidth,
  captureDistance,
  releaseDistance,
  dribbleOffset,
  dribbleStrength,
  dribbleMaxSpeed,
  chargeSeconds,
  powerTiming,
  shots,
  fieldLength,
  goalWidth,
  centerRadius,
  shotCooldown,
  fixedDelta,
} from './config.js';

const chargeTicks = Math.round(chargeSeconds / fixedDelta);

function finishCharge(shot) {
  shot.phase = shot.type === 'power' ? 'timing' : 'windup';
  shot.ticks = 0;
}

// 두 번째 D를 누른 순간에 보이던 눈금을 고정한다.
function lockTiming(shot) {
  const { greenStart, greenEnd } = powerTiming;
  if (shot.marker < greenStart) shot.result = 'early';
  else if (shot.marker > greenEnd) shot.result = 'late';
  else shot.result = 'perfect';
}

// 녹색에서 멀리 벗어날수록 조준 오차가 커진다. 같은 입력은 같은 궤적을 낸다.
function powerShotError(aim, distance) {
  if (aim.result === 'perfect') return 0;
  const { greenStart, greenEnd } = powerTiming;
  const early = aim.result === 'early';
  const error = early
    ? (greenStart - aim.marker) / greenStart
    : (aim.marker - greenEnd) / (1 - greenEnd);
  const direction = aim.z || (early ? -1 : 1);
  return direction * distance * (0.04 + 0.18 * error);
}

// 조준점은 골문 중앙에서 위(-Z), 아래(+Z)로 얼마나 떨어졌는지로 정한다.
function targetOnGoal(aim, ballZ) {
  if (aim.z) {
    // 가까운 기둥 바깥쪽에서 차면 공의 반지름만큼 여유가 더 필요하다.
    const outsidePost = aim.z * ballZ > goalWidth / 2;
    const postMargin = outsidePost ? 0.95 : aim.type === 'normal' || aim.type === 'low' ? 0.53 : aim.x ? 0.95 : 0.75;
    return aim.z * (goalWidth / 2 - postMargin);
  }
  // 측면에서 앞키만 누른 감아차기는 먼 쪽 골포스트를 향해 말려 들어간다.
  if (aim.type === 'finesse' && aim.x) {
    return -Math.sign(ballZ) * Math.min(1, Math.abs(ballZ) / 9) * (goalWidth / 2 - 1.4);
  }
  return 0;
}

// ZD는 공중에서 원호를 그린 뒤 그 끝의 접선 방향으로 계속 날아간다.
function planFinesse(dx, dz, side, aimZ, ballZ, speed, verticalSpeed) {
  const distance = Math.hypot(dx, dz);
  if (distance < 1 || dx * side <= 0) return null;

  const { maxBendDegrees, maxCurveDistance } = shots.finesse;
  // 방향을 한 번만 선택한다. 반대 부호의 회전이 섞여 사라지는 구간을 없앤다.
  const launchSide = aimZ || (Math.abs(ballZ) < 1 ? side : Math.sign(ballZ));
  const goalAngle = Math.atan2(Math.abs(dz), Math.abs(dx));
  const safeAngle = (Math.PI / 2 - goalAngle) * 0.45;
  // 24m를 넘으면 발사각을 줄이되 장거리에서도 첫 방향이 분명하게 보이게 한다.
  const distanceScale = Math.min(1, Math.max(0.66, 24 / distance));
  const maxAngle = maxBendDegrees * Math.PI / 180 * distanceScale;
  const launch = Math.min(maxAngle, safeAngle);

  // 예상 체공 거리 안에서만 휜다. 멀리서 차도 회전량이 계속 커지지 않는다.
  const curveSeconds = Math.min(0.8, 0.8 * 2 * verticalSpeed / gravity);
  const chord = Math.min(distance, maxCurveDistance, speed * curveSeconds);
  const ratio = chord / distance;
  const halfTurn = Math.min(chord * 0.028, launch / (2 - ratio));
  if (halfTurn < 0.0001) return null;

  // 원호 이후의 직선 구간까지 고려해 발사각을 정한다.
  const endAngle = Math.asin(ratio * Math.sin(halfTurn));
  const sign = side * launchSide;
  const curvature = 2 * Math.sin(halfTurn) / chord;
  // 첫 물리 스텝에서 공이 직선으로 가는 거리를 고려해 중간 각도로 출발한다.
  const halfStep = speed * fixedDelta / 2;
  return {
    side,
    offset: sign * (2 * halfTurn - endAngle - curvature * halfStep),
    turn: -sign * curvature,
    remaining: 2 * halfTurn / curvature - halfStep,
  };
}

// 드리블 상태 생성
export function createDribble() {
  let pending = null;
  let curve = null;
  let hasBall = false;
  let cooldown = 0;
  let shotCollider = null;
  let originalGroups = 0;

  function restoreCollision() {
    if (!shotCollider) return;
    shotCollider.setCollisionGroups(originalGroups);
    shotCollider = null;
  }

  // 선수가 바라보는 방향
  let directionX = 1;
  let directionZ = 0;
  let attackSide = 1;
  let teamSide = 0;
  let settling = false;

  // 경기 중에는 22명 중 공을 소유한 한 명에게만 드리블을 연결한다.
  function take(playerBody, side, facing) {
    reset();
    teamSide = side;
    directionX = facing?.x ?? side;
    directionZ = facing?.z ?? 0;
    hasBall = true;
    settling = true;
    // 발 앞에서 공을 돌릴 때 자신의 몸만 통과한다. 다른 선수의 충돌은 유지한다.
    ignoreKicker(playerBody);
  }

  function ignoreKicker(playerBody) {
    if (shotCollider) return;
    shotCollider = playerBody.collider(0);
    originalGroups = shotCollider.collisionGroups();
    shotCollider.setCollisionGroups(0);
  }

  function release(playerBody) {
    hasBall = false;
    cooldown = shotCooldown;
    ignoreKicker(playerBody);
  }

  function update(playerBody, ballBody, autoCapture = true) {
    cooldown = Math.max(0, cooldown - fixedDelta);
    // 1. 선수와 공의 위치
    const p = playerBody.translation();
    const b = ballBody.translation();

    // 2. 선수의 이동 속도
    const v = playerBody.linvel();

    const speed = Math.hypot(v.x, v.z);

    // 3. 이동 방향 기억
    if (speed > 0.01) {
      directionX = v.x / speed;
      directionZ = v.z / speed;
      if (v.x !== 0) attackSide = Math.sign(v.x);
    }

    // 4. 선수와 공 사이의 거리
    const distance = Math.hypot(b.x - p.x, b.z - p.z);

    // 공이 선수 몸을 벗어나면 재소유 대기 중에도 다시 충돌한다.
    if (shotCollider && !hasBall) {
      const ballVelocity = ballBody.linvel();
      const movingAway = (b.x - p.x) * (ballVelocity.x - v.x)
        + (b.z - p.z) * (ballVelocity.z - v.z);
      const clearance = playerWidth / Math.SQRT2 + ballRadius;
      if (cooldown === 0 || (movingAway > 0 && distance > clearance)) {
        restoreCollision();
      }
    }

    if (curve) {
      const velocity = ballBody.linvel();
      const speed = Math.hypot(velocity.x, velocity.z);
      const step = speed * fixedDelta;
      // 착지나 골대 충돌 뒤에는 Rapier의 반발과 마찰만 적용한다.
      if (b.y <= ballRadius + 0.01 || b.x * curve.side >= fieldLength / 2 - ballRadius ||
          speed < 5 || velocity.x * curve.side <= 0 || curve.remaining <= 0) {
        curve = null;
      } else {
        const angle = Math.atan2(velocity.z, velocity.x)
          + Math.min(step, curve.remaining) * curve.turn;
        ballBody.setLinvel({
          x: speed * Math.cos(angle), y: velocity.y, z: speed * Math.sin(angle),
        }, true);
        curve.remaining -= step;
      }
    }

    // 5. 공 소유권 획득
    if (
      autoCapture && cooldown === 0 &&
      !hasBall &&
      distance < captureDistance &&
      b.y < ballRadius + 0.3
    ) {
      hasBall = true;
      curve = null;
    }

    // 6. 공 소유권 상실
    if (b.y <= ballRadius + 0.15) settling = false;
    if (distance > releaseDistance || (!settling && b.y > ballRadius + 0.5)) {
      hasBall = false;
    }

    // 공을 소유하지 않았다면 종료
    if (!hasBall) return;

    // 7. 공의 목표 위치
    const targetX = p.x + directionX * dribbleOffset;

    const targetZ = p.z + directionZ * dribbleOffset;

    // 8. 공이 따라갈 속도 계산
    let velocityX = v.x + (targetX - b.x) * dribbleStrength;

    let velocityZ = v.z + (targetZ - b.z) * dribbleStrength;

    // 9. 최대 속도 제한
    const ballSpeed = Math.hypot(velocityX, velocityZ);

    if (ballSpeed > dribbleMaxSpeed) {
      velocityX = (velocityX / ballSpeed) * dribbleMaxSpeed;

      velocityZ = (velocityZ / ballSpeed) * dribbleMaxSpeed;
    }

    // 10. 공의 속도 적용
    ballBody.setLinvel(
      {
        x: velocityX,
        y: settling ? -Math.min(6, (b.y - ballRadius) * 12) : ballBody.linvel().y,
        z: velocityZ,
      },
      true
    );
  }

  function reset() {
    pending = null;
    curve = null;
    restoreCollision();
    hasBall = false;
    directionX = 1;
    directionZ = 0;
    attackSide = 1;
    teamSide = 0;
    settling = false;
    cooldown = 0;
  }

  function cancelShot() {
    pending = null;
  }

  function updateShot(playerBody, ballBody, requests, keys) {
    // 슛 후에는 결과만 잠깐 표시한다. 다음 소유권을 얻으면 즉시 새 슛이 가능하다.
    if (pending?.phase === 'feedback') {
      pending.ticks--;
      if (pending.ticks <= 0 || hasBall) pending = null;
    }
    if (!hasBall) {
      if (pending?.phase !== 'feedback') pending = null;
      requests.length = 0;
      return;
    }
    for (const request of requests) {
      if (request.action !== 'press' && request.action !== 'release') continue;
      if (request.action === 'release') {
        if (pending?.phase === 'charging') finishCharge(pending);
      } else if (!pending) {
        pending = {
          type: request.type, x: request.x, z: request.z,
          phase: 'charging', ticks: 0, charge: 1 / chargeTicks, marker: 0, result: null,
        };
      } else if (pending.phase === 'timing' && !pending.result) {
        lockTiming(pending);
      } else if (pending.phase === 'windup' && pending.type === 'normal' && request.type === 'normal') {
        // DD는 첫 D에서 정한 강도를 그대로 사용한다.
        pending.type = 'low';
      }
    }
    requests.length = 0;
    if (!pending) return;
    // 방향키를 짧게 눌렀다 떼도 슛 준비 중에는 각 축의 마지막 입력을 유지한다.
    if (keys) {
      const x = Number(Boolean(keys.ArrowRight)) - Number(Boolean(keys.ArrowLeft));
      const z = Number(Boolean(keys.ArrowDown)) - Number(Boolean(keys.ArrowUp));
      if (x) pending.x = x;
      if (z) pending.z = z;
    }

    pending.ticks++;
    if (pending.phase === 'charging') {
      pending.charge = pending.ticks / chargeTicks;
      if (pending.ticks >= chargeTicks) finishCharge(pending);
      return;
    }

    const delayTicks = Math.round(shots[pending.type].delay / fixedDelta);
    if (pending.phase === 'timing' && !pending.result) {
      pending.marker = pending.ticks / delayTicks;
      if (pending.ticks >= delayTicks) pending.result = 'miss';
    }
    if (pending.ticks < delayTicks) return;

    shoot(playerBody, ballBody, pending);
    pending.phase = 'feedback';
    pending.ticks = Math.round((pending.type === 'power' ? 0.5 : 0.2) / fixedDelta);
  }

  function shoot(playerBody, ballBody, aim) {
    const shot = shots[aim.type];
    const b = ballBody.translation();
    const side = teamSide || aim.x || (Math.abs(b.x) < centerRadius ? attackSide : Math.sign(b.x));
    const dx = side * fieldLength / 2 - b.x;
    let dz = targetOnGoal(aim, b.z) - b.z;
    if (aim.type === 'power') dz += powerShotError(aim, Math.abs(dx));
    let angle = Math.atan2(dz, dx);
    const velocity = playerBody.linvel();
    const forward = Math.max(0, velocity.x * Math.cos(angle) + velocity.z * Math.sin(angle));
    // 절반까지는 속도를, 절반을 넘기면 높이를 더 크게 늘린다.
    const under = Math.max(0, 1 - 2 * aim.charge);
    const over = Math.max(0, 2 * aim.charge - 1);
    const strength = 1 - (aim.type === 'low' ? 0.24 : 0.4) * under + 0.2 * over;
    const midrange = aim.type === 'normal' ? Math.max(0, Math.min(1, (Math.abs(dx) - 14) / 12)) : 0;
    const strike = shot.power * strength * (1 + 0.065 * midrange);
    const impulse = strike + ballBody.mass() * forward * 0.6;
    const extraLift = aim.type === 'low' ? 0.2 * over : 0.2 * over + 0.6 * over ** 2 + 0.1 * midrange;
    let lift = shot.lift * (1 - 0.7 * under + extraLift);

    if (aim.type === 'finesse') {
      // 근거리에서는 골문 앞에서 너무 높이 뜨지 않게 한다.
      lift *= 0.75 + 0.25 * Math.min(1, Math.hypot(dx, dz) / 18);
      curve = planFinesse(dx, dz, side, aim.z, b.z, impulse / ballBody.mass(), lift / ballBody.mass());
      if (curve) angle += curve.offset;
    }

    release(playerBody);

    // 드리블 위치 보정 속도를 빼고 선수의 이동 속도에 슛 충격량을 더한다.
    ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    const spin = curve ? -Math.sign(curve.turn) * 28 : 0;
    ballBody.setAngvel({ x: 0, y: spin, z: 0 }, true);
    ballBody.applyImpulse({
      x: Math.cos(angle) * impulse,
      y: lift,
      z: Math.sin(angle) * impulse,
    }, true);
  }

  return {
    update, reset, updateShot, cancelShot, take, release, shoot,
    get hasBall() { return hasBall; },
    get shotMeter() { return pending; },
  };
}
