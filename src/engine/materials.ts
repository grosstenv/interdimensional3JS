import * as THREE from 'three';

export type PbrOptions = Omit<THREE.MeshStandardMaterialParameters, 'color'> & {
  color?: THREE.ColorRepresentation;
};

/** Creates a PBR material. Defaults to a soft dielectric with medium roughness. */
export function pbr(
  color: THREE.ColorRepresentation = 0x9aa3ad,
  options: PbrOptions = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    roughness: 0.55,
    metalness: 0.15,
    ...options,
    color: options.color ?? color,
  });
}

/** Brushed or polished metal. */
export function metal(
  color: THREE.ColorRepresentation = 0xc4ccd6,
  options: PbrOptions = {},
): THREE.MeshStandardMaterial {
  return pbr(color, { roughness: 0.28, metalness: 0.95, ...options });
}

/** Painted plastic or rubber. */
export function plastic(
  color: THREE.ColorRepresentation = 0xe6e9ee,
  options: PbrOptions = {},
): THREE.MeshStandardMaterial {
  return pbr(color, { roughness: 0.42, metalness: 0.02, ...options });
}

/** Self-lit emissive material for visors, screens, energy cores, and lamps. */
export function glow(
  color: THREE.ColorRepresentation = 0x4fe3ff,
  intensity = 2.2,
  options: PbrOptions = {},
): THREE.MeshStandardMaterial {
  return pbr(color, {
    roughness: 0.3,
    metalness: 0,
    emissive: color,
    emissiveIntensity: intensity,
    ...options,
  });
}
