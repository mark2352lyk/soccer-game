import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ballRadius, ballDamping, fieldLength, fieldWidth, fieldMargin } from './config.js';

function createBallTexture() {
  const canvas = document.createElement('canvas');

  canvas.width = 512;
  canvas.height = 256;

  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = '#151515';

  // 간단한 검은색 오각형 무늬
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 6; col++) {
      const cx = col * 85 + 20 + (row % 2) * 25;

      const cy = row * 85 + 42;

      ctx.beginPath();

      for (let i = 0; i < 5; i++) {
        const angle = (i * Math.PI * 2) / 5 - Math.PI / 2;

        const x = cx + Math.cos(angle) * 23;
        const y = cy + Math.sin(angle) * 23;

        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }

      ctx.closePath();
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  return texture;
}

// 공이 높이 뜰 때도 잔디 위에서 좌우로 얼마나 휘는지 보이게 한다.
export function createBallShadow(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const shade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  shade.addColorStop(0, 'rgba(0, 15, 5, 0.85)');
  shade.addColorStop(0.55, 'rgba(0, 15, 5, 0.55)');
  shade.addColorStop(1, 'rgba(0, 15, 5, 0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 64, 64);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(ballRadius * 3, ballRadius * 3),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  return function updateShadow({ x, y, z }) {
    const height = Math.max(0, y - ballRadius);
    shadow.visible = y > 0 && Math.abs(x) < fieldLength / 2 + fieldMargin
      && Math.abs(z) < fieldWidth / 2 + fieldMargin;
    shadow.position.set(x, 0.022, z);
    shadow.scale.setScalar(1 + 0.18 * height);
    shadow.material.opacity = 1 / (1 + 0.28 * height);
  };
}

export function createBall(scene, world) {
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(ballRadius, 32, 24),
    new THREE.MeshStandardMaterial({
      map: createBallTexture(),
      roughness: 0.65,
    })
  );

  scene.add(ball);

  const ballBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, ballRadius, 0)
      .setLinearDamping(ballDamping)
      .setAngularDamping(0.25)
      .setCcdEnabled(true)
  );

  world.createCollider(
    RAPIER.ColliderDesc.ball(ballRadius)
      .setMass(0.43)
      .setRestitution(0.5)
      .setFriction(0.7),
    ballBody
  );
  return { ball, ballBody };
}

export function resetBall(ballBody) {
  ballBody.setTranslation(
    {
      x: 0,
      y: ballRadius,
      z: 0,
    },
    true
  );

  ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);

  ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

export function checkBall(ballBody) {
  const position = ballBody.translation();

  if (
    Math.abs(position.x) > fieldLength / 2 + fieldMargin + 4 ||
    Math.abs(position.z) > fieldWidth / 2 + fieldMargin + 3 ||
    position.y < -2
  ) {
    resetBall(ballBody);
  }
}
