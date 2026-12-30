import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { createWorld } from '../src/physics.js';
import { createField } from '../src/field.js';
import { createBall } from '../src/ball.js';
import { createPlayer, updatePlayer } from '../src/player.js';
import { createDribble } from '../src/dribble.js';
import { createCameraController } from '../src/camera.js';
import { ballRadius, chargeSeconds, fieldLength, fixedDelta, goalHeight, goalWidth, shots } from '../src/config.js';

// Node에서는 공의 무늬를 그리는 캔버스만 대체한다.
const noop = () => {};
const context = { fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop };
globalThis.document = { createElement: () => ({ getContext: () => context }) };

async function traceShot(side, aim, distance, startZ = 0, mode = 'standing', type = 'finesse') {
  const world = await createWorld();
  try {
    const scene = new Scene();
    createField(scene, world);
    const { player, playerBody } = createPlayer(scene, world);
    const { ballBody } = createBall(scene, world);
    const dribble = createDribble();
    const x = side * (fieldLength / 2 - distance);
    playerBody.setTranslation({ x: x - side * 0.85, y: 0.9, z: startZ }, true);
    ballBody.setTranslation({ x, y: ballRadius, z: startZ }, true);
    player.position.copy(playerBody.translation());
    const camera = new PerspectiveCamera(47, 1918 / 862, 2, 250);
    const follow = createCameraController(camera, player);
    const lateInput = mode === 'late';
    const sprint = mode === 'sprint';
    const request = {
      action: 'press',
      type: type === 'low' ? 'normal' : type,
      x: mode === 'vertical' ? 0 : side,
      z: lateInput ? 0 : aim,
    };
    const requests = [request];
    // 기존 기준 궤적은 50% 충전, 파워슛은 녹색 중앙에 재입력한 경우다.
    const releaseTick = Math.round(chargeSeconds / 2 / fixedDelta);
    const timingTick = releaseTick + Math.round(shots.power.delay * 0.77 / fixedDelta);
    const frames = [];
    let previousY;
    for (let tick = 0; tick < 300; tick++) {
      const press = sprint || (lateInput && tick === 3);
      const keys = {
        ArrowUp: press && aim < 0, ArrowDown: press && aim > 0,
        ArrowLeft: sprint && side < 0, ArrowRight: sprint && side > 0, Shift: sprint,
      };
      updatePlayer(playerBody, keys, dribble.shotMeter?.phase);
      const before = ballBody.linvel();
      const start = ballBody.translation();
      dribble.update(playerBody, ballBody);
      if (frames.length && ballBody.translation().y <= ballRadius + 0.01) {
        assert.deepEqual(ballBody.linvel(), before, '착지 후 감아차기 보정이 남음');
      }
      if (tick === releaseTick) requests.push({ action: 'release' });
      if (type === 'low' && tick === releaseTick + 6) requests.push(request);
      if (type === 'power' && tick === timingTick) requests.push(request);
      dribble.updateShot(playerBody, ballBody, requests, keys);
      world.step();
      const v = ballBody.linvel();
      const pos = ballBody.translation();
      if (sprint && !frames.length) {
        player.position.copy(playerBody.translation());
        follow(world.timestep, false);
        camera.updateMatrixWorld();
        const y = new Vector3().copy(pos).project(camera).y;
        if (v.y > 1) assert((y - previousY) * aim < 0, '화면에서 첫 방향이 반대임');
        previousY = y;
      }
      if (frames.length || Math.hypot(v.x, v.z) > 13) frames.push({ start, pos, v });
      if (side * pos.x >= fieldLength / 2 + ballRadius) break;
    }
    return frames;
  } finally {
    world.free();
  }
}

// 위에서 볼 때 출발점과 골라인 도착점을 이은 직선에서 가장 멀리 떨어진 거리.
function maxBend(frames) {
  const a = frames[0].start;
  const b = frames.at(-1).pos;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return Math.max(...frames.map(({ pos }) =>
    Math.abs(dx * (pos.z - a.z) - dz * (pos.x - a.x)) / Math.hypot(dx, dz)
  ));
}

test('정지 슛의 속도와 높이 차이, 30m 도달 시간', async () => {
  for (const type of ['normal', 'low', 'finesse', 'power']) {
    const frames = await traceShot(1, 0, 30, 0, 'standing', type);
    const v = frames[0].v;
    const speed = Math.hypot(v.x, v.z) * 3.6;
    const minimum = { normal: 95, low: 98, finesse: 90, power: 125 };
    assert(speed > minimum[type], type);
    assert(frames.at(-1).pos.x >= fieldLength / 2 + ballRadius, type);
    assert(frames.length < 120, type);
    if (type === 'low') assert(Math.max(...frames.map(f => f.pos.y)) < 0.4);
    if (type !== 'finesse') assert(maxBend(frames) < 0.05);
  }
});

for (const side of [-1, 1]) {
  for (const aim of [-1, 1]) {
    const label = (side > 0 ? '오른쪽 골대' : '왼쪽 골대') + (aim < 0 ? ' ↑' : ' ↓');
    test(label + ' 중거리 ZD가 측면에서도 직선이 되지 않음', async () => {
      for (const z of [0, -aim * 4, -aim * 10]) {
        const frames = await traceShot(side, aim, 20, z);
        assert(maxBend(frames) > 2, '시작 Z ' + z);
      }
    });

    test(label + ' 측면에서 앞키와 위아래 단독 입력으로 포스트 선택', async () => {
      const z = aim * 10;
      const ahead = await traceShot(side, 0, 20, z);
      const near = await traceShot(side, aim, 20, z, 'vertical');
      const far = await traceShot(side, -aim, 20, z, 'vertical');
      for (const frames of [ahead, near, far]) {
        assert(frames.at(-1).pos.x * side >= fieldLength / 2 + ballRadius);
      }
      assert(ahead.at(-1).pos.z * aim < -1);
      assert(near.at(-1).pos.z * aim > 2);
      assert(far.at(-1).pos.z * aim < -2);
    });

    test(label + ' 정면과 측면에서 출발 방향과 도착 구석을 따로 확인', async () => {
      for (const distance of [12, 20, 30]) {
        for (const z of [0, -aim * 10, aim * 4]) {
          const frames = await traceShot(side, aim, distance, z);
          const first = frames[0].v;
          const end = frames.at(-1).pos;
          const info = label + ' 거리 ' + distance + ' 시작 Z ' + z;
          assert(first.x * side > 0 && first.z * aim > 0, info);
          assert(end.x * side >= fieldLength / 2 + ballRadius, info);
          assert(end.z * aim > 1 && Math.abs(end.z) < goalWidth / 2 - ballRadius, info);
          assert(end.y < goalHeight - ballRadius, info);
        }
      }
    });

    test(label + ' 장거리에서 반대쪽으로 꺾이거나 계속 회전하지 않음', async () => {
      for (const distance of [40, 50]) {
        const frames = await traceShot(side, aim, distance);
        assert(frames[0].v.z * aim > 0);
        assert(frames.every(({ pos }) => pos.z * aim > 0));
        // 조준한 구석까지의 거리와 휘어짐을 분리해 검사한다.
        assert(maxBend(frames) < 4);
        const end = frames.at(-1).pos;
        assert(end.x * side >= fieldLength / 2 + ballRadius);
        assert(end.z * aim > 1 && Math.abs(end.z) < goalWidth / 2 - ballRadius);
        const angle = v => Math.atan2(v.z, side * v.x);
        assert(Math.abs(angle(frames[0].v) - angle(frames[30].v)) > 0.1);
      }
    });

    test(label + ' ZD 직후 방향키를 짧게 눌러도 조준 유지', async () => {
      const frames = await traceShot(side, aim, 20, 0, 'late');
      assert(frames[0].v.z * aim > 0);
      assert(frames.at(-1).pos.z * aim > 1);
    });

    test(label + ' 대각선 질주 중 기본 카메라에서 보이는 첫 방향', async () => {
      for (const distance of [12, 20, 30, 40, 50]) {
        const frames = await traceShot(side, aim, distance, 0, 'sprint');
        assert(frames[0].v.z * aim > 0);
      }
    });
  }
}
