import assert from 'node:assert/strict';
import test from 'node:test';
import { ballRadius, fieldLength, fieldWidth, goalHeight, lineWidth } from '../src/config.js';
import { getRestart } from '../src/restarts.js';

const halfLength = fieldLength / 2;
const halfWidth = fieldWidth / 2;
const clearance = lineWidth / 2 + ballRadius;
const point = (x, z, y = ballRadius) => ({ x, y, z });

for (const side of [-1, 1]) {
  test('공 전체가 터치라인을 넘은 위치에서 상대가 스로인한다 ' + side, () => {
    const limit = side * (halfWidth + clearance);
    const before = point(0, limit - side * 0.2);
    assert.equal(getRestart(before, point(2, limit), side), null);

    const restart = getRestart(before, point(5, limit + side * 0.3, 3), side);
    assert.equal(restart.type, 'throwIn');
    assert.equal(restart.side, -side);
    assert.equal(restart.z, side * halfWidth);
    assert(Math.abs(restart.x - 2) < 1e-8);
  });

  test('골라인에서 마지막 접촉 팀으로 코너킥과 골킥을 정한다 ' + side, () => {
    const before = point(side * halfLength, -10);
    const after = point(side * (halfLength + 1), -10);
    assert.deepEqual(getRestart(before, after, -side), {
      type: 'corner', side, x: side * (halfLength - 0.2), z: -halfWidth + 0.2,
    });
    assert.deepEqual(getRestart(before, after, side), {
      type: 'goalKick', side: -side, x: side * (halfLength - 3), z: -3.5,
    });
  });

  test('득점과 크로스바 위로 넘어간 공을 구별한다 ' + side, () => {
    const start = side * halfLength;
    const end = start + side * (clearance + 0.1);
    assert.equal(getRestart(point(start, 0, 1), point(end, 0, 1), side), null);
    const high = goalHeight + ballRadius;
    assert.equal(getRestart(point(start, 0, high), point(end, 0, high), side).type, 'goalKick');
  });
}

test('한 틱에 코너 양쪽 선을 넘었으면 먼저 벗어난 선으로 재개한다', () => {
  const before = point(halfLength - 0.4, halfWidth - 0.1);
  assert.equal(getRestart(before, point(halfLength + 0.9, halfWidth + 0.45), -1).type, 'corner');
  assert.equal(getRestart(before, point(halfLength + 0.9, halfWidth + 1.1), -1).type, 'throwIn');
});

test('한 번 바깥으로 나간 공이 계속 이동해도 재개가 한 번만 잡힌다', () => {
  const before = point(5, halfWidth + clearance + 0.1);
  assert.equal(getRestart(before, point(6, before.z + 0.6), 1), null);
});
