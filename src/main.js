import './style.css';
import { fixedDelta, goalPauseSeconds } from './config.js';
import { createWorld } from './physics.js';
import { createGraphics } from './graphics.js';
import { createField } from './field.js';
import { createBall, createBallShadow } from './ball.js';
import { createInput } from './input.js';
import { createCameraController } from './camera.js';
import { createHud } from './hud.js';
import { createMatch } from './match.js';
import { keyLabel, loadBindings } from './controls.js';
import { createMenu } from './menu.js';

const world = await createWorld();
const { scene, camera, renderer } = createGraphics();
createField(scene, world);
const { ball, ballBody } = createBall(scene, world);
const updateShadow = createBallShadow(scene);
const match = createMatch(scene, world, ballBody);
const score = { home: 0, away: 0 };
const bindings = loadBindings();
const hud = createHud(action => keyLabel(bindings[action]));
let restartTicks = 0;
let restartSide = 1;

let menu;
const input = createInput(resetGame, match.cancel, {
  bindings,
  isEnabled: () => menu?.playing === true,
});
const { keys, view, requests } = input;
menu = createMenu(bindings, input.clear, input.clear);
window.addEventListener('blur', () => {
  if (menu.playing) menu.open();
});

function kickOff() {
  restartTicks = 0;
  requests.length = 0;
  match.kickOff(restartSide);
  hud.update(score);
}

function resetGame() {
  restartSide = 1;
  score.home = 0;
  score.away = 0;
  kickOff();
}

function stepGame() {
  if (restartTicks > 0) {
    // 득점 직후에는 공이 그물에 부딪히는 물리 계산만 이어간다.
    world.step();
    restartTicks--;
    if (restartTicks === 0) kickOff();
    return;
  }

  match.step(keys, requests);

  const team = match.advancePhysics();
  if (team) {
    score[team]++;
    restartSide = team === 'home' ? -1 : 1;
    match.stop();
    hud.update(score, team);
    restartTicks = Math.round(goalPauseSeconds / fixedDelta);
  }
}

function syncGraphics() {
  match.sync();
  const ballPosition = ballBody.translation();
  const ballRotation = ballBody.rotation();

  ball.position.set(ballPosition.x, ballPosition.y, ballPosition.z);
  updateShadow(ballPosition);

  ball.quaternion.set(
    ballRotation.x,
    ballRotation.y,
    ballRotation.z,
    ballRotation.w
  );
}

let accumulator = 0;
let lastTime = null;

hud.update(score);
syncGraphics();

const focus = { position: match.selected.player.position.clone() };
const updateCamera = createCameraController(camera, focus);

function animate(time) {
  requestAnimationFrame(animate);

  if (lastTime === null) {
    lastTime = time;
  }

  const delta = Math.min((time - lastTime) / 1000, 0.1);

  lastTime = time;

  accumulator = menu.playing ? accumulator + delta : 0;

  // 고정 시간 간격으로 물리 계산
  while (accumulator >= fixedDelta) {
    stepGame();
    accumulator -= fixedDelta;
  }

  syncGraphics();
  // 패스 도중에도 공과 수신자가 같이 보이도록 기존 카메라의 추적점만 옮긴다.
  const selected = match.selected.player.position;
  focus.position.copy(ball.position).lerp(selected, match.owner === match.selected ? 0.85 : 0.3);
  focus.position.y = selected.y;
  updateCamera(delta, menu.playing ? view.overview : true, Boolean(match.restart));

  renderer.render(scene, camera);
  hud.updateShot(match.shotMeter, match.meterPlayer.player.position, camera, match.players, ball.position);
  hud.updateRestart(match.restart);
}

requestAnimationFrame(animate);
