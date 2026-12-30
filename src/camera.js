import { MathUtils, Vector3 } from 'three';
import { fieldLength, fieldWidth, fieldMargin } from './config.js';

export function createCameraController(camera, player) {
  const tracked = player.position.clone();
  const focus = new Vector3();
  const { lerp, clamp, degToRad } = MathUtils;
  let wide = 0;

  function updateCamera(delta, overview, restarting = false) {
    const smoothing = 1 - Math.exp(-6 * delta);
    tracked.lerp(player.position, smoothing);
    wide = lerp(wide, overview ? 1 : 0, smoothing);

    // 좁은 화각과 긴 촬영 거리로 가까운 쪽과 먼 쪽의 크기 차이를 줄인다.
    const pitch = degToRad(lerp(40, 44, wide));
    const fov = lerp(26, 24, wide);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    // 화면 위아래 끝에서 지면에 닿는 두 광선으로 촬영 높이를 계산한다.
    const halfFov = degToRad(fov / 2);
    const nearSlope = 1 / Math.tan(pitch + halfFov);
    const farSlope = 1 / Math.tan(pitch - halfFov);
    const maxMargin = fieldMargin / 2;
    // Reveal the remaining runoff only as the player approaches the lower edge.
    const extra = (fieldMargin - maxMargin + 0.5)
      * MathUtils.smoothstep(tracked.z, fieldWidth / 2 - 3, fieldWidth / 2 + 4);
    const span = lerp(fieldWidth * 0.75, fieldWidth + maxMargin + extra, wide);
    const height = span / (farSlope - nearSlope);
    const offset = height / Math.tan(pitch);
    const nearReach = offset - height * nearSlope;
    const farReach = span - nearReach;

    // 터치라인 근처에서는 경기장 안쪽을 더 보여 준다.
    const edge = fieldWidth / 2 + (restarting ? fieldMargin + 1 : maxMargin);
    const shift = clamp(tracked.z * 0.1, -maxMargin / 2, maxMargin / 2);
    const wideZ = (span + extra) / 2 - nearReach + shift;
    const z = clamp(
      lerp(tracked.z + 3, wideZ, wide),
      farReach - edge,
      edge + extra - nearReach
    );

    // A fixed reference depth keeps vertical runs from moving the camera sideways.
    const depth = height / Math.sin(pitch);
    const halfWidth = depth * Math.tan(halfFov) * camera.aspect;
    const limit = Math.max(8, fieldLength / 2 + fieldMargin - halfWidth * 0.68);
    const x = clamp(tracked.x, -limit, limit);
    focus.set(x, 0, z);
    camera.position.set(x, height, z + offset);
    camera.lookAt(focus);
  }

  updateCamera(0, false);
  return updateCamera;
}
