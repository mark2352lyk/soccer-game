import assert from 'node:assert/strict';
import test from 'node:test';
import { getScoringTeam } from '../src/field.js';
import { fieldLength, lineWidth, ballRadius, goalWidth, goalHeight } from '../src/config.js';

const edge = fieldLength / 2 + lineWidth / 2;
const threshold = edge + ballRadius;

for (const [side, team] of [[1, 'home'], [-1, 'away']]) {
  const ball = (x, y = ballRadius, z = 0) => ({ x: side * x, y, z });

  test(team + ' 득점은 공 전체가 흰 선을 벗어날 때 한 번만 기록', () => {
    assert.equal(getScoringTeam(ball(edge - 1), ball(edge)), null);
    assert.equal(getScoringTeam(ball(edge), ball(threshold)), null);
    assert.equal(getScoringTeam(ball(threshold), ball(threshold + 0.01)), team);
    assert.equal(getScoringTeam(ball(threshold + 0.01), ball(threshold + 1)), null);
    assert.equal(getScoringTeam(ball(threshold + 1), ball(edge)), null);
  });

  test(team + ' 골대 옆, 크로스바 위, 지면 아래 통과 제외', () => {
    for (const z of [-goalWidth / 2, goalWidth / 2]) {
      assert.equal(getScoringTeam(ball(edge, 1, z), ball(edge + 1, 1, z)), null);
    }
    for (const y of [-1, goalHeight, goalHeight + 1]) {
      assert.equal(getScoringTeam(ball(edge, y), ball(edge + 1, y)), null);
    }
  });

  test(team + ' 대각선 슛은 프레임 끝이 아닌 통과 순간에 판정', () => {
    const inside = goalWidth / 2 - ballRadius - 0.1;
    const outside = inside + 0.25;
    const from = threshold - 0.1;
    const to = threshold + 0.4;
    assert.equal(getScoringTeam(ball(from, 1, inside), ball(to, 1, outside)), team);
    assert.equal(getScoringTeam(ball(from, 1, outside), ball(to, 1, inside)), null);
    assert.equal(getScoringTeam(ball(from, goalHeight), ball(to, goalHeight - 0.4)), null);
  });
}
