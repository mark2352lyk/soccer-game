import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  fieldLength,
  fieldWidth,
  fieldMargin,
  lineWidth,
  goalWidth,
  goalHeight,
  goalDepth,
  ballRadius,
  postSize,
  penaltyDepth,
  penaltyWidth,
  goalAreaDepth,
  goalAreaWidth,
  centerRadius,
  penaltyDistance,
} from './config.js';

// 공의 뒤쪽 끝까지 골라인 밖으로 나가려면 중심이 이 거리를 넘어야 한다.
const goalThreshold = fieldLength / 2 + lineWidth / 2 + ballRadius;

export function getScoringTeam(before, after) {
  const side = Math.sign(after.x);
  const start = side * before.x;
  const end = side * after.x;
  if (start > goalThreshold || end <= goalThreshold) return null;

  // 빠른 대각선 슛도 선을 넘는 순간의 높이와 좌우 위치로 판정한다.
  const t = (goalThreshold - start) / (end - start);
  const y = before.y + (after.y - before.y) * t;
  const z = before.z + (after.z - before.z) * t;
  if (y <= 0 || y + ballRadius > goalHeight || Math.abs(z) + ballRadius > goalWidth / 2) {
    return null;
  }
  return side === 1 ? 'home' : 'away';
}

export function createField(scene, world) {
  const groundMaterial = new THREE.MeshStandardMaterial({
    color: 0x286c32,
  });

  // 경기장 바깥 여유 공간까지 포함
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(
      fieldLength + fieldMargin * 2,
      fieldWidth + fieldMargin * 2
    ),
    groundMaterial
  );

  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // 바닥 물리 속성
  const groundBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.1, 0)
  );

  world.createCollider(
    RAPIER.ColliderDesc.cuboid(
      (fieldLength + fieldMargin * 2) / 2,
      0.1,
      (fieldWidth + fieldMargin * 2) / 2
    ).setFriction(0.8),
    groundBody
  );

  const grassColors = [
    new THREE.MeshStandardMaterial({
      color: 0x35853c,
    }),
    new THREE.MeshStandardMaterial({
      color: 0x3d9545,
    }),
  ];

  const stripeCount = 14;
  const stripeLength = fieldLength / stripeCount;

  for (let i = 0; i < stripeCount; i++) {
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(stripeLength, fieldWidth),
      grassColors[i % 2]
    );

    grass.rotation.x = -Math.PI / 2;

    grass.position.set(
      -fieldLength / 2 + stripeLength / 2 + i * stripeLength,
      0.005,
      0
    );

    scene.add(grass);
  }

  const whiteMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
  });

  function createLine(x, z, width, length) {
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(width, length),
      whiteMaterial
    );

    line.rotation.x = -Math.PI / 2;
    line.position.set(x, 0.015, z);

    scene.add(line);
  }

  // 위쪽 터치라인
  createLine(0, -fieldWidth / 2, fieldLength, lineWidth);

  // 아래쪽 터치라인
  createLine(0, fieldWidth / 2, fieldLength, lineWidth);

  // 왼쪽 골라인
  createLine(-fieldLength / 2, 0, lineWidth, fieldWidth);

  // 오른쪽 골라인
  createLine(fieldLength / 2, 0, lineWidth, fieldWidth);

  // 중앙선
  createLine(0, 0, lineWidth, fieldWidth);

  function createArc(x, z, radius, startAngle, angleLength) {
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(
        radius - lineWidth,
        radius,
        96,
        1,
        startAngle,
        angleLength
      ),
      whiteMaterial
    );

    arc.rotation.x = -Math.PI / 2;
    arc.position.set(x, 0.015, z);

    scene.add(arc);
  }

  // 중앙 원
  createArc(0, 0, centerRadius, 0, Math.PI * 2);

  // 점 생성 함수
  function createMark(x, z) {
    const mark = new THREE.Mesh(
      new THREE.CircleGeometry(0.11, 24),
      whiteMaterial
    );

    mark.rotation.x = -Math.PI / 2;
    mark.position.set(x, 0.016, z);

    scene.add(mark);
  }

  // 센터 마크
  createMark(0, 0);

  function createPenaltyArea(side) {
    const goalX = (side * fieldLength) / 2;

    // 페널티 구역 앞쪽 선
    createLine(goalX - side * penaltyDepth, 0, lineWidth, penaltyWidth);

    // 페널티 구역 위쪽 선
    createLine(
      goalX - (side * penaltyDepth) / 2,
      -penaltyWidth / 2,
      penaltyDepth,
      lineWidth
    );

    // 페널티 구역 아래쪽 선
    createLine(
      goalX - (side * penaltyDepth) / 2,
      penaltyWidth / 2,
      penaltyDepth,
      lineWidth
    );

    // 골 에어리어 앞쪽 선
    createLine(goalX - side * goalAreaDepth, 0, lineWidth, goalAreaWidth);

    // 골 에어리어 위쪽 선
    createLine(
      goalX - (side * goalAreaDepth) / 2,
      -goalAreaWidth / 2,
      goalAreaDepth,
      lineWidth
    );

    // 골 에어리어 아래쪽 선
    createLine(
      goalX - (side * goalAreaDepth) / 2,
      goalAreaWidth / 2,
      goalAreaDepth,
      lineWidth
    );

    // 페널티 마크
    const penaltyX = goalX - side * penaltyDistance;

    createMark(penaltyX, 0);

    // 페널티 아크
    const arcAngle = Math.acos((penaltyDepth - penaltyDistance) / centerRadius);

    const direction = side === -1 ? 0 : Math.PI;

    createArc(penaltyX, 0, centerRadius, direction - arcAngle, arcAngle * 2);
  }

  createPenaltyArea(-1);
  createPenaltyArea(1);

  createArc(-fieldLength / 2, -fieldWidth / 2, 1, -Math.PI / 2, Math.PI / 2);

  createArc(-fieldLength / 2, fieldWidth / 2, 1, 0, Math.PI / 2);

  createArc(fieldLength / 2, -fieldWidth / 2, 1, Math.PI, Math.PI / 2);

  createArc(fieldLength / 2, fieldWidth / 2, 1, Math.PI / 2, Math.PI / 2);

  function createStaticBox(width, height, depth, x, y, z, color) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial({
        color: color,
      })
    );

    mesh.position.set(x, y, z);
    scene.add(mesh);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z)
    );

    world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        width / 2,
        height / 2,
        depth / 2
      ).setRestitution(0.4),
      body
    );

    return mesh;
  }

  function createGoal(side) {
    const x = (side * fieldLength) / 2;

    const postZ = goalWidth / 2 + postSize / 2;

    // 기둥 2개
    for (const z of [-postZ, postZ]) {
      createStaticBox(
        postSize,
        goalHeight,
        postSize,
        x,
        goalHeight / 2,
        z,
        0xffffff
      );
    }

    // 크로스바
    createStaticBox(
      postSize,
      postSize,
      goalWidth + postSize * 2,
      x,
      goalHeight + postSize / 2,
      0,
      0xffffff
    );

    const backX = x + side * goalDepth;

    // 골대 뒤쪽 지지대
    for (const z of [-postZ, postZ]) {
      createStaticBox(
        0.08,
        goalHeight,
        0.08,
        backX,
        goalHeight / 2,
        z,
        0xdddddd
      );

      createStaticBox(
        goalDepth,
        0.08,
        0.08,
        x + (side * goalDepth) / 2,
        goalHeight,
        z,
        0xdddddd
      );
    }

    // 그물의 선 좌표 저장
    const netVertices = [];

    function netLine(x1, y1, z1, x2, y2, z2) {
      netVertices.push(x1, y1, z1, x2, y2, z2);
    }

    // 뒤쪽 및 위쪽 그물
    for (let i = 0; i <= 32; i++) {
      const z = -postZ + (2 * postZ * i) / 32;

      netLine(backX, 0, z, backX, goalHeight, z);

      netLine(x, goalHeight, z, backX, goalHeight, z);
    }

    // 뒤쪽 및 측면 그물
    for (let i = 0; i <= 12; i++) {
      const y = (goalHeight * i) / 12;

      netLine(backX, y, -postZ, backX, y, postZ);

      for (const z of [-postZ, postZ]) {
        netLine(x, y, z, backX, y, z);
      }
    }

    // 측면 및 위쪽 그물
    for (let i = 0; i <= 10; i++) {
      const netX = x + (side * goalDepth * i) / 10;

      for (const z of [-postZ, postZ]) {
        netLine(netX, 0, z, netX, goalHeight, z);
      }

      netLine(netX, goalHeight, -postZ, netX, goalHeight, postZ);
    }

    const netGeometry = new THREE.BufferGeometry();

    netGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(netVertices, 3)
    );

    const net = new THREE.LineSegments(
      netGeometry,
      new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.5,
      })
    );

    scene.add(net);

    // 보이지 않는 그물 충돌체
    function createNetCollider(hx, hy, hz, px, py, pz) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(px, py, pz)
      );

      world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setRestitution(0.1),
        body
      );
    }

    // 뒤쪽 그물 충돌
    createNetCollider(0.04, goalHeight / 2, postZ, backX, goalHeight / 2, 0);

    // 양쪽 측면 그물 충돌
    for (const z of [-postZ, postZ]) {
      createNetCollider(
        goalDepth / 2,
        goalHeight / 2,
        0.04,
        x + (side * goalDepth) / 2,
        goalHeight / 2,
        z
      );
    }

    // 위쪽 그물 충돌
    createNetCollider(
      goalDepth / 2,
      0.04,
      postZ,
      x + (side * goalDepth) / 2,
      goalHeight,
      0
    );
  }

  createGoal(-1);
  createGoal(1);

  function createCornerFlag(x, z) {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 1.5, 8),
      whiteMaterial
    );

    pole.position.set(x, 0.75, z);
    scene.add(pole);

    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.3),
      new THREE.MeshBasicMaterial({
        color: 0xffdd00,
        side: THREE.DoubleSide,
      })
    );

    flag.position.set(x + 0.2, 1.35, z);

    scene.add(flag);
  }

  for (const x of [-fieldLength / 2, fieldLength / 2]) {
    for (const z of [-fieldWidth / 2, fieldWidth / 2]) {
      createCornerFlag(x, z);
    }
  }
}
