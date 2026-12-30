import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  playerWidth,
  playerGroup,
  playerHeight,
  playerSpeed,
  fieldLength,
  fieldWidth,
  fieldMargin,
  fixedDelta,
} from './config.js';

export function createPlayer(scene, world, model) {
  const player = model ?? new THREE.Mesh(
    new THREE.BoxGeometry(playerWidth, playerHeight, playerWidth),
    new THREE.MeshStandardMaterial({
      color: 0xff2222,
    })
  );

  scene.add(player);

  const playerBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicVelocityBased().setTranslation(
      -2,
      playerHeight / 2,
      0
    )
  );

  // 둥근 윗면을 사용해 공이 머리 위에 얹힌 채로 멈추는 일을 줄인다.
  const radius = playerWidth / 2;
  world.createCollider(
    RAPIER.ColliderDesc.capsule(playerHeight / 2 - radius, radius)
      .setFriction(0.5).setCollisionGroups((playerGroup << 16) | 0xffff),
    playerBody
  );
  return { player, playerBody };
}

export function updatePlayer(playerBody, keys, shotPhase) {
  let moveX = 0;
  let moveZ = 0;

  if (keys.ArrowRight) moveX += 1;
  if (keys.ArrowLeft) moveX -= 1;
  if (keys.ArrowUp) moveZ -= 1;
  if (keys.ArrowDown) moveZ += 1;

  const length = Math.hypot(moveX, moveZ);

  if (length > 0) {
    moveX /= length;
    moveZ /= length;
  }

  // Shift를 누르면 질주
  let speed = playerSpeed;

  if (keys.Shift) {
    speed = playerSpeed * 1.4;
  }

  // 충전 중에는 보폭을 줄이고, 디딤발을 짚는 동안은 조준해도 크게 이동하지 않는다.
  if (shotPhase === 'charging') speed *= 0.5;
  if (shotPhase === 'windup' || shotPhase === 'timing') speed *= 0.15;

  let velocityX = moveX * speed;
  let velocityZ = moveZ * speed;

  const position = playerBody.translation();

  // 선수의 다음 위치 계산
  const nextX = position.x + velocityX * fixedDelta;

  const nextZ = position.z + velocityZ * fixedDelta;

  const limitX = fieldLength / 2 + fieldMargin - playerWidth / 2;

  const limitZ = fieldWidth / 2 + fieldMargin - playerWidth / 2;

  // 경기장 이탈 방지
  if ((nextX > limitX && velocityX > 0) || (nextX < -limitX && velocityX < 0)) {
    velocityX = 0;
  }

  if ((nextZ > limitZ && velocityZ > 0) || (nextZ < -limitZ && velocityZ < 0)) {
    velocityZ = 0;
  }

  playerBody.setLinvel(
    {
      x: velocityX,
      y: 0,
      z: velocityZ,
    },
    true
  );
}

export function resetPlayer(playerBody) {
  playerBody.setTranslation({ x: -2, y: playerHeight / 2, z: 0 }, true);
  playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
}
