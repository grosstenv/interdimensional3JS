import * as THREE from 'three';
import type { Vec3 } from './geometry';

export type Key = [time: number, value: Vec3];

// IK target keyframes use ordinary position tracks on the hidden target object.

function sorted(keys: Key[]): Key[] {
  if (keys.length === 0) throw new Error('Keyframe tracks require at least one key.');
  return [...keys].sort((a, b) => a[0] - b[0]);
}

function flatTimes(keys: Key[]): Float32Array {
  return new Float32Array(keys.map(([time]) => time));
}

/**
 * Rotation keyframes in degrees (XYZ Euler), converted to quaternion keys.
 * `target` is a bone or object name: the track path becomes `${target}.quaternion`.
 */
export function rotationTrack(
  target: string,
  keys: Key[],
  order: THREE.EulerOrder = 'XYZ',
): THREE.QuaternionKeyframeTrack {
  const list = sorted(keys);
  const values = new Float32Array(list.length * 4);
  const euler = new THREE.Euler();
  const quaternion = new THREE.Quaternion();
  list.forEach(([, value], index) => {
    euler.set(
      THREE.MathUtils.degToRad(value[0]),
      THREE.MathUtils.degToRad(value[1]),
      THREE.MathUtils.degToRad(value[2]),
      order,
    );
    quaternion.setFromEuler(euler);
    quaternion.toArray(values, index * 4);
  });
  return new THREE.QuaternionKeyframeTrack(`${target}.quaternion`, flatTimes(list), values);
}

/** Local-space position keyframes. Track path: `${target}.position`. */
export function positionTrack(target: string, keys: Key[]): THREE.VectorKeyframeTrack {
  const list = sorted(keys);
  const values = new Float32Array(list.length * 3);
  list.forEach(([, value], index) => {
    values[index * 3] = value[0];
    values[index * 3 + 1] = value[1];
    values[index * 3 + 2] = value[2];
  });
  return new THREE.VectorKeyframeTrack(`${target}.position`, flatTimes(list), values);
}

/** Animates a rig.addIKChain target object in local space. Track path: `${target}.position`. */
export function ikTargetTrack(target: string, keys: Key[]): THREE.VectorKeyframeTrack {
  return positionTrack(target, keys);
}

/** Animates a rig.addIKChain pole target object in local space. Track path: `${poleTargetName}.position`. */
export function ikPoleTrack(poleTargetName: string, keys: Key[]): THREE.VectorKeyframeTrack {
  return positionTrack(poleTargetName, keys);
}

/** Local-space scale keyframes. Track path: `${target}.scale`. */
export function scaleTrack(target: string, keys: Key[]): THREE.VectorKeyframeTrack {
  const list = sorted(keys);
  const values = new Float32Array(list.length * 3);
  list.forEach(([, value], index) => {
    values[index * 3] = value[0];
    values[index * 3 + 1] = value[1];
    values[index * 3 + 2] = value[2];
  });
  return new THREE.VectorKeyframeTrack(`${target}.scale`, flatTimes(list), values);
}

/**
 * Builds an AnimationClip. `duration` is in seconds; keys beyond it are ignored
 * by playback. The `loop` hint is stored in clip.userData and used by the UI.
 */
export function clip(
  name: string,
  duration: number,
  tracks: THREE.KeyframeTrack[],
  loop = true,
): THREE.AnimationClip {
  if (!name) throw new Error('anim.clip requires a name.');
  if (!(duration > 0)) throw new Error('anim.clip duration must be greater than zero.');
  if (tracks.length === 0) throw new Error('anim.clip requires at least one track.');
  const result = new THREE.AnimationClip(name, duration, tracks);
  result.userData = { ...result.userData, loop };
  return result;
}
