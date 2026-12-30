import robotSource from '../examples/rigged_robot.ts?raw';
import knightSource from '../examples/char_lowpoly_knight.ts?raw';
import roverSource from '../examples/vehicle_rover.ts?raw';
import armSource from '../examples/mech_hydraulic_arm.ts?raw';
import towerSource from '../examples/arch_modular_tower.ts?raw';
import crateSource from '../examples/prop_sci_fi_crate.ts?raw';
import treeSource from '../examples/nature_stylized_tree.ts?raw';
import orrerySource from '../examples/showcase_arcane_orrery.ts?raw';

export type TemplateCategory =
  | 'Characters & Robots'
  | 'Vehicles & Machines'
  | 'Architecture & Props'
  | 'Nature';

export interface ExampleTemplate {
  id: string;
  label: string;
  filename: string;
  category: TemplateCategory;
  description: string;
  source: string;
}

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  'Characters & Robots',
  'Vehicles & Machines',
  'Architecture & Props',
  'Nature',
];

export const TEMPLATES: ExampleTemplate[] = [
  {
    id: 'rigged_robot',
    label: 'Spark Robot (rigged)',
    filename: 'rigged_robot.ts',
    category: 'Characters & Robots',
    description: 'Built-in 17-bone skinned robot with Idle and Wave clips.',
    source: robotSource,
  },
  {
    id: 'char_lowpoly_knight',
    label: 'Low-Poly Knight',
    filename: 'char_lowpoly_knight.ts',
    category: 'Characters & Robots',
    description: 'Faceted armor plates and a two-leg CCD IK walk cycle.',
    source: knightSource,
  },
  {
    id: 'vehicle_rover',
    label: 'Sci-Fi Rover',
    filename: 'vehicle_rover.ts',
    category: 'Vehicles & Machines',
    description: 'Grounded chassis, suspension arms, and four animated wheels.',
    source: roverSource,
  },
  {
    id: 'mech_hydraulic_arm',
    label: 'Hydraulic Arm',
    filename: 'mech_hydraulic_arm.ts',
    category: 'Vehicles & Machines',
    description: '4-axis industrial arm driven by an animated CCD IK target.',
    source: armSource,
  },
  {
    id: 'showcase_arcane_orrery',
    label: 'Arcane Orrery (Showcase)',
    filename: 'showcase_arcane_orrery.ts',
    category: 'Architecture & Props',
    description: 'Flagship CC0 PBR temple with CSG arcade, GLSL core, planetary gears, and an IK arm.',
    source: orrerySource,
  },
  {
    id: 'arch_modular_tower',
    label: 'Modular Clock Tower',
    filename: 'arch_modular_tower.ts',
    category: 'Architecture & Props',
    description: 'CC0 stone and wood PBR masonry with a ticking clock hand.',
    source: towerSource,
  },
  {
    id: 'prop_sci_fi_crate',
    label: 'Sci-Fi Crate',
    filename: 'prop_sci_fi_crate.ts',
    category: 'Architecture & Props',
    description: 'CC0 metal PBR prop with a hinged, hydraulic lid animation.',
    source: crateSource,
  },
  {
    id: 'nature_stylized_tree',
    label: 'Stylized Tree',
    filename: 'nature_stylized_tree.ts',
    category: 'Nature',
    description: 'Procedural canopy with a custom GLSL wind-sway shader.',
    source: treeSource,
  },
];

export const DEFAULT_TEMPLATE = TEMPLATES[0];

export function findTemplate(id: string): ExampleTemplate | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

export function findTemplateByFilename(filename: string): ExampleTemplate | undefined {
  return TEMPLATES.find((template) => template.filename === filename);
}
