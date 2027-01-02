# interdimensional3JS

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Open%20Studio-5aa9ff?style=flat-square)](https://grosstenv.github.io/interdimensional3JS/)

interdimensional3JS is a browser-native, AI-friendly 3D modeling, rigging, and animation studio built on Vite, TypeScript, and Three.js. Write TypeScript builder scripts in the built-in editor and watch procedural models rebuild live in a Blender-style viewport — or let an external coding agent drive the same studio through a local CLI and HTTP bridge.

> **Live Demo Note:** The hosted browser demo is a lightweight preview and does not include all features. The full procedural sculpting toolkit, close-up vision inspection, CLI, HTTP bridge, and `stdio` MCP server require running the project locally (`npm run dev` / `npm run mcp`).

![interdimensional3JS studio demo: the Spark robot waving in the viewport](docs/demo.gif)

## Features

- **Live viewport:** PBR preview lighting and shadows, orbit/pan/zoom, click selection, move/rotate/scale gizmo for meshes, groups, and bones, skeleton/grid/wireframe helpers, preset views (perspective, front, side, top), and frame-selection shortcuts.
- **Script-first modeling:** in-browser TypeScript transpilation with a CodeMirror editor. Compile errors leave the current scene untouched; runtime errors roll back to the last good build.
- **Procedural & organic sculpting toolkit:** transformed primitives, multi-brush vertex sculpting (`geo.sculpt` with clay/inflate/flatten/pinch/smooth/crease & symmetry), mesh modifiers (`geo.deform`: bend, twist, taper, wave), deterministic surface noise (`geo.noise`), `geo.lathe`, `geo.tube` with radial tapering, `geo.extrude`, `geo.subdivide`, smoothed normals, `geo.autoUV` box/cylindrical UV reprojection for sculpted and CSG meshes, CSG union/subtract/intersect, PBR material presets, and exportable lights.
- **Materials & shaders:** DOM-free procedural DataTexture generators (wood grain, brushed/weathered metal, Perlin/simplex noise, grid/checker) with automatic normal and roughness maps, 12 committed ambientCG CC0 1K PBR presets (`metal`, `wood`, `stone`, `fabric`, `brick`, `ground`, `concrete`, `marble`, `leather`, `tiles`, `painted_metal`, `roof`) via `mat.pbrFromCC0(...)`, and custom GLSL materials (`mat.customShader`).
- **Rigging and animation:** named bone hierarchies, automatic proximity skinning (or rigid bone binding), quaternion/position/scale keyframes, looping clips, CCD inverse kinematics with animatable target gizmos and `poleTarget` bend-plane control plus per-bone degree-based joint `constraints`, and a timeline with transport, scrubbing, speed, and loop controls.
- **Physics clip baking:** tag secondary-motion bodies with `physics.markBody(...)`, preview gravity/spring/wind/ground collisions in the timeline, then bake them into standard position/quaternion keyframe tracks with `physics.bakeClips(root, clips, { fps })` (default 30 fps) — or let `export glb --bake-physics` do it automatically.
- **Spatial sockets:** create tagged mount points with `studio.socket(name, position, rotation?, parent?)`. `describe()` and `agent inspect` report each socket's evaluated world-space `position` and `rotation` in `scene.sockets`.
- **Geometric self-check:** automated floating-part, overlap, and balance diagnostics exposed in the Inspector, `agent inspect --self-check`, and the MCP `inspect` tool. Exempt intentional assembly overlaps by name with `mesh.userData.allowOverlapWith = ['OtherMeshName']`.
- **Scene panels:** hierarchy tree, inspector for transforms, materials, and lights, and an animation timeline.
- **Exports:** binary glTF (`.glb` with skeleton and selected clips), Wavefront OBJ (static pose), and standalone Three.js TypeScript (`createModel()`), downloadable from the topbar.
- **Example templates:** topbar **Template** selector with seven categorized examples (flagship Arcane Orrery, low-poly IK knight, hydraulic IK arm, sci-fi rover, modular clock tower, sci-fi crate, stylized tree) plus the built-in Spark robot demo.
- **Built-in demo "Spark":** a procedural, CSG-sculpted, skinned robot with a 17-bone rig and `Idle`/`Wave` clips.
- **Agent bridge and CLI:** a long-poll bridge inside the Vite dev server plus a command-line client for building scripts, inspecting scenes, capturing clean multi-angle & close-up (`--focus` / `--zoom`) screenshots, and exporting files from the same live studio.

## Quick start

Requires Node.js 20 or newer.

```bash
npm install
npx playwright install chromium   # only needed for the headless agent CLI fallback
npm run dev                       # open http://127.0.0.1:5173
npm run build                     # type-check and production bundle
```

Edit the builder script on the left and press **Ctrl/Cmd+Enter** or the **Run** button to rebuild. Pick one of the built-in examples from the topbar **Template** menu to load it into the editor and rebuild instantly. Other shortcuts: `W`/`E`/`R` switch move/rotate/scale, `F` frames the selection or scene, and `Space` toggles playback.

Meshes modified by `geo.sculpt`, `geo.deform`, `geo.noise`, or `csg` booleans can regenerate clean UVs for tiled procedural materials before export:

```ts
const sculpted = geo.sculpt(geo.box(1, 1, 1, { segments: 2 }), [
  { brush: 'clay', center: [0, 0.5, 0.5], delta: [0, 0, 0.15], radius: 0.6, strength: 0.4 },
]);
const boxUV = geo.autoUV(sculpted, { mode: 'box', scale: [2, 2], padding: 0.02 });
studio.mesh(boxUV, mat.proceduralNoise(), 'SculptedBlock');

const barrel = geo.autoUV(geo.cylinder(0.4, 0.4, 1.1), { mode: 'cylindrical' });
studio.mesh(barrel, mat.proceduralWood(), 'Barrel');
```

Options: `mode: 'box' | 'cylindrical'` (default `'box'`), `scale: number | [u, v]` (default `1`), and `padding: 0..0.49` (default `0`). Indexed and non-indexed geometries are both supported.

### Physics baking, IK constraints, sockets, and self-check exemptions

```ts
// Bake marked secondary-motion bodies into standard position/quaternion tracks.
studio.clips = physics.bakeClips(studio.root, studio.clips, { fps: 30 });

// CCD IK: steer the bend plane and clamp local joint angles (degrees).
const chain = rig.addIKChain(rig, {
  name: 'reach',
  bones: ['upper', 'lower', 'hand'],
  target: [0.8, 1.0, 0.4],
  poleTarget: [0, 1.5, 0.8],
  constraints: { upper: { min: [-45, -45, -90], max: [45, 45, 90] } },
});
studio.clips.push(anim.clip('Reach', 1.5, [
  anim.ikTargetTrack(chain.targetName, [[0, [0.8, 1.0, 0.4]]]),
  anim.ikPoleTrack(chain.poleTargetName, [[0, [0, 1.5, 0.8]]]),
]));

// World-space mount point (optional parent): local transform, reported in scene.sockets.
const nozzle = studio.socket('Nozzle', [0.8, 0.8, 0], [0, 0, 0]);

// Intentional assembly overlap: either mesh can exempt the other by reported name.
const arm = studio.mesh(geo.capsule(0.1, 1.2), mat.plastic(), 'Arm');
arm.userData.allowOverlapWith = ['Base'];
```

### Agent CLI in brief

```bash
npm run --silent agent -- status
npm run --silent agent -- exec model.ts
npm run --silent agent -- shot --script model.ts --clip Wave --time 0.8 --out shots/wave.png
npm run --silent agent -- export glb --script model.ts --clip Wave --out model.glb
npm run --silent agent -- inspect --script model.ts --name Arm --json
```

When a studio tab is open in a browser, the CLI drives that live instance. Otherwise it starts the dev server on demand and uses a temporary headless Chromium window. See [AGENT_GUIDE.md](AGENT_GUIDE.md) for the full CLI, HTTP endpoints, builder API signatures, and a minimal rigged example.

### Local MCP server

`npm run mcp` starts a zero-cost local MCP server over stdio that exposes the CLI as native tools: `exec`, `shot` (returns PNG image content), `inspect`, and `export`. Point any stdio MCP client at the command, for example in an MCP config:

```json
{
  "mcpServers": {
    "interdimensional3js": {
      "command": "npm",
      "args": ["run", "--silent", "mcp"],
      "cwd": "/path/to/interdimensional3JS"
    }
  }
}
```

## Architecture

| Path | Role |
| --- | --- |
| `src/engine/` | DOM-free core: `Studio` lifecycle and scene description, geometry, materials, CSG, rigging/skinning, animation tracks, script transpilation, GLB/OBJ/TS exporters, and standalone model codegen. |
| `src/ui/` | `StudioApp` shell and panels: CodeMirror editor, Three.js viewport (rendering, picking, gizmo, helpers, clean captures), hierarchy, inspector, timeline, and topbar. |
| `src/bridge/` | Browser-side `AgentClient` and shared bridge protocol types. |
| `scripts/` | Vite dev-server agent bridge middleware (`vite-agent-bridge.ts`) and the CLI (`agent.ts`). |
| `src/examples/` | Eight builder-script templates: the built-in Spark robot plus seven categorized procedural, CC0 PBR, and IK-rigged examples, including the flagship Arcane Orrery showcase. |

Builder scripts export an async function receiving `{ studio, THREE, geo, mat, csg, rig, anim, physics }`. `Studio` owns an exportable `root` group and animation `clips`; UI panels and the agent bridge attach to its change events, so script runs, reset, and rollback all update one canvas. The viewport keeps preview lights, grid, helpers, and capture logic outside the asset root so exported and captured output contains only the authored scene.

## Example templates

Choose any template from the topbar **Template** menu, or run its script with `npm run --silent agent -- inspect --script src/examples/<file>.ts --self-check`. Preview renders were captured with the agent CLI's `shot` command and are stored in `docs/examples/`.

| Template | Category | Preview |
| :--- | :--- | :--- |
| [Arcane Orrery Showcase](src/examples/showcase_arcane_orrery.ts) — all 9 new CC0 PBR sets + wood, CSG arcade temple, sculpted reliefs, GLSL energy core, planetary gears, and an IK arm. | Architecture & Props | ![Arcane Orrery](docs/examples/showcase_arcane_orrery.gif) |
| [Low-Poly Knight](src/examples/char_lowpoly_knight.ts) — rigid faceted armor and a two-leg CCD IK walk cycle. | Characters & Robots | ![Low-poly knight](docs/examples/char_lowpoly_knight.png?v=2) |
| [Sci-Fi Rover](src/examples/vehicle_rover.ts) — four-wheel rover with suspension arms and a rolling animation. | Vehicles & Machines | ![Sci-fi rover](docs/examples/vehicle_rover.png) |
| [Hydraulic Arm](src/examples/mech_hydraulic_arm.ts) — 4-axis industrial arm driven by an animated CCD IK target. | Vehicles & Machines | ![Hydraulic arm](docs/examples/mech_hydraulic_arm.png) |
| [Modular Clock Tower](src/examples/arch_modular_tower.ts) — CC0 stone and wood PBR masonry with a ticking clock hand. | Architecture & Props | ![Modular clock tower](docs/examples/arch_modular_tower.png) |
| [Sci-Fi Crate](src/examples/prop_sci_fi_crate.ts) — CC0 metal PBR prop with a hinged hydraulic lid animation. | Architecture & Props | ![Sci-fi crate](docs/examples/prop_sci_fi_crate.png) |
| [Stylized Tree](src/examples/nature_stylized_tree.ts) — noisy procedural canopy with a custom GLSL wind-sway shader. | Nature | ![Stylized tree](docs/examples/nature_stylized_tree.png) |

The built-in [Spark robot](src/examples/rigged_robot.ts) remains the default starter template.

## Development and security notes

- The dev server and `/__agent/*` bridge bind to loopback (`127.0.0.1`) by default and have no authentication or CORS headers. The bridge can execute arbitrary builder scripts, and the CLI reads scripts and writes screenshots/exports at paths you provide, so do not expose the dev server to untrusted networks or the public internet. The bridge is only mounted by `vite dev`; production builds contain no agent endpoints.
- Local scratch output (`.artifacts/`, `shots/`, `.agent/`, environment files, caches) is covered by `.gitignore`.
- Dependencies are limited to permissive licenses (MIT, Apache-2.0, ISC, BSD-3-Clause); no GPL/MPL packages are used.

## License

interdimensional3JS is licensed under the **GNU Affero General Public License v3.0** (AGPL-3.0). See [LICENSE](LICENSE).

**Dual licensing:** if AGPL-3.0 does not fit your project (for example, because you want to ship proprietary derivatives without AGPL source obligations), a separate commercial license is available from the copyright holder. Open an issue in this repository to discuss commercial terms.
