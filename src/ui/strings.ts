/** Centralized English UI copy: labels, tooltips, statuses, settings, and toasts. */

const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

export const MOD_LABEL = IS_MAC ? 'Cmd' : 'Ctrl';
export const MOD_ENTER = IS_MAC ? '⌘↵' : 'Ctrl↵';

export function modShortcut(key: string, shift = false): string {
  const prefix = IS_MAC ? '⌘' : 'Ctrl+';
  return `${prefix}${shift ? (IS_MAC ? '⇧' : 'Shift+') : ''}${key}`;
}

const plural = (count: number, singular: string, pluralForm = `${singular}s`): string =>
  `${count} ${count === 1 ? singular : pluralForm}`;

export const UI = {
  app: {
    title: 'interdimensional3JS Studio',
    aria: {
      editor: 'Builder script editor',
      viewport: '3D viewport',
      scenePanels: 'Scene panels',
      sceneStats: 'Scene statistics',
    },
    viewLabels: {
      perspective: 'Perspective',
      front: 'Front',
      side: 'Side',
      top: 'Top',
    },
    modeLabels: {
      translate: 'Move',
      rotate: 'Rotate',
      scale: 'Scale',
    },
    empty: {
      title: 'Nothing on stage yet',
      hint: 'Fix the script error and run it again to build your model.',
    },
    hint: {
      drag: 'Drag',
      orbit: 'orbit',
      pan: 'Right-drag',
      panAction: 'pan',
      zoom: 'Scroll',
      zoomAction: 'zoom',
      click: 'Click',
      select: 'select',
      dot: '·',
    },
    initialStatus: 'Initializing studio…',
    enginePrefix: 'three r',
    fileInputAria: 'Open script or model file',
    fileAccept: '.ts,.js,.glb,.gltf,.obj',
  },
  topbar: {
    brandTitle: 'interdimensional3JS Studio',
    brandName: 'interdimensional',
    brandJs: 'JS',
    brandSub: 'Studio',
    sourceTitle: 'Active builder script',
    sourceFallback: 'untitled',
    template: {
      label: 'Template',
      aria: 'Load a built-in example template',
      title: 'Load a built-in example template',
      placeholder: 'Custom script',
    },
    overview: {
      label: 'Overview',
      title: 'Back to the landing page',
    },
    historyGroup: 'History',
    transformGroup: 'Transform tools',
    viewsGroup: 'Camera views',
    undo: {
      title: (shortcut: string) => `Undo (${shortcut})`,
      label: 'Undo',
    },
    redo: {
      title: (shortcut: string) => `Redo (${shortcut})`,
      label: 'Redo',
    },
    tools: {
      translate: { label: 'Move', title: 'Move tool (W)' },
      rotate: { label: 'Rotate', title: 'Rotate tool (E)' },
      scale: { label: 'Scale', title: 'Scale tool (R)' },
    },
    views: {
      perspective: { label: 'Persp', title: 'Perspective view' },
      front: { label: 'Front', title: 'Front view' },
      side: { label: 'Side', title: 'Side view' },
      top: { label: 'Top', title: 'Top view' },
    },
    open: {
      label: 'Open',
      title: (shortcut: string) => `Open script or model file (${shortcut})`,
      aria: 'Open file',
    },
    settings: {
      label: 'Settings',
      title: 'Studio settings',
      aria: 'Settings',
    },
    reset: {
      title: 'Restore the built-in Spark demo',
      aria: 'Restore built-in demo',
    },
    stats: {
      aria: 'Scene statistics',
      objects: 'Objects',
      triangles: 'Triangles',
      bones: 'Bones',
      clips: 'Clips',
    },
  },
  editor: {
    eyebrow: 'Builder',
    title: 'Script',
    run: {
      label: 'Run',
      title: (shortcut: string) => `Run script (${shortcut})`,
    },
    status: {
      ready: 'Ready',
      building: 'Building…',
      built: (durationMs: number) => `Built in ${durationMs} ms`,
      failedRolledBack: 'Build failed · rolled back',
      failedSceneKept: 'Build failed · scene kept',
      failed: 'Build failed',
      runningDetail: 'Building…',
      errorSuffixRolledBack: '\n\nShowing the last good build. Fix the error and run again.',
      errorSuffixSceneKept: '\n\nThe current scene was left untouched.',
    },
    sourceFallback: 'builder.ts',
  },
  hierarchy: {
    eyebrow: 'Scene',
    title: 'Hierarchy',
    frame: {
      title: 'Frame selection in viewport (F)',
      aria: 'Frame selection',
    },
    hint: 'Click select · Double-click frame',
    empty: {
      title: 'No objects yet.',
      hint: 'Run a script to build your model.',
    },
    count: (total: number, bones: number) =>
      bones > 0 ? `${plural(total, 'object')} · ${plural(bones, 'bone')}` : plural(total, 'object'),
    kind: {
      skinned: 'Skinned mesh',
      mesh: 'Mesh',
      bone: 'Bone',
      light: 'light',
      group: 'Group',
      unnamed: '(unnamed)',
    },
    kinds: {
      skinnedMesh: 'Skinned mesh',
      mesh: 'Mesh',
      bone: 'Bone',
      lightSuffix: ' light',
      group: 'Group',
    },
  },
  inspector: {
    eyebrow: 'Properties',
    title: 'Inspector',
    empty: {
      glyph: '◎',
      title: 'Nothing selected',
      hint: 'Pick an object in the viewport or hierarchy to edit its transform and PBR properties.',
    },
    types: {
      skinned: 'Skinned Mesh',
      mesh: 'Mesh',
      bone: 'Bone',
      light: 'Light',
      group: 'Group',
    },
    summary: {
      unnamed: '(unnamed)',
      tris: (count: number) => `${count.toLocaleString('en-US')} tris`,
      bones: (count: number) => plural(count, 'bone'),
      childOf: (name: string) => `child of ${name}`,
      skeletonRoot: 'skeleton root',
      children: (count: number) => plural(count, 'child', 'children'),
      skinnedNote:
        'Skinned mesh — its transform is driven by the skeleton. Select a bone in the Hierarchy to pose it, or switch clips in the Timeline.',
      boneNote:
        'Bone transforms are local to the parent joint. An active clip overrides them while playing.',
    },
    sections: {
      transform: 'Transform',
      material: 'Material',
      light: 'Light',
      local: 'local',
      world: 'world',
    },
    labels: {
      position: 'Position',
      rotation: 'Rotation',
      scale: 'Scale',
      slot: 'Slot',
      baseColor: 'Base Color',
      metalness: 'Metalness',
      roughness: 'Roughness',
      emission: 'Emission',
      glow: 'Glow',
      opacity: 'Opacity',
      color: 'Color',
      intensity: 'Intensity',
    },
    material: {
      noControls: 'This material type has no editable PBR controls.',
    },
    selfCheck: {
      label: 'Self-Check',
      title: 'Run geometric self-check (floating parts, overlaps, balance)',
      idle: 'Not run',
      pass: 'Pass',
      fail: 'Issues',
      run: 'Run Check',
      rerun: 'Re-check',
      summary: (errors: number, warnings: number, meshes: number) =>
        `${errors} error${errors === 1 ? '' : 's'} · ${warnings} warning${warnings === 1 ? '' : 's'} · ${plural(meshes, 'mesh', 'meshes')}`,
      com: (x: string | number, y: string | number, z: string | number) => `COM [${x}, ${y}, ${z}]`,
      noIssues: 'No floating parts, excessive overlaps, or balance issues detected.',
    },
  },
  timeline: {
    eyebrow: 'Playback',
    title: 'Timeline',
    clips: (count: number) => `${count} clip${count === 1 ? '' : 's'}`,
    play: {
      title: (shortcut: string) => `Play (${shortcut})`,
      aria: 'Play',
    },
    pause: {
      title: (shortcut: string) => `Pause (${shortcut})`,
      aria: 'Pause',
    },
    restart: {
      title: 'Restart clip',
      aria: 'Restart clip',
    },
    clipAria: 'Animation clip',
    scrubAria: 'Timeline position',
    options: {
      speed: 'Speed',
      speedAria: 'Playback speed',
      loop: 'Loop',
      speeds: [
        { value: '0.25', label: '0.25×' },
        { value: '0.5', label: '0.5×' },
        { value: '1', label: '1×' },
        { value: '1.5', label: '1.5×' },
        { value: '2', label: '2×' },
      ],
    },
    empty: {
      title: 'No animation clips',
      hint: 'Add anim.clip(...) in your script to animate bones.',
    },
    tracks: (count: number) => plural(count, 'track'),
    physics: {
      label: 'Physics Preview',
      title: 'Toggle lightweight secondary-motion, gravity, and ground-collision preview (y >= 0)',
      on: 'Physics preview enabled.',
      off: 'Physics preview disabled.',
    },
    ik: {
      label: 'IK',
      hint: 'Select an IK target to move it with the transform gizmo.',
    },
  },
  settings: {
    title: 'Settings',
    subtitle: 'Studio preferences',
    close: {
      label: 'Close',
      title: 'Close settings (Esc)',
    },
    sections: {
      appearance: 'Appearance',
      viewport: 'Viewport helpers',
      camera: 'Camera & shadows',
      export: 'Export preset',
    },
    theme: {
      label: 'Theme',
      hint: 'Auto follows your operating system preference.',
      auto: 'Auto',
      dark: 'Dark',
      light: 'Light',
    },
    toggles: {
      grid: { label: 'Show grid', hint: 'Display the reference floor grid.' },
      axes: { label: 'Show axes', hint: 'Display the origin axis helper.' },
      wireframe: { label: 'Wireframe', hint: 'Overlay mesh edges in wireframe mode.' },
      skeleton: { label: 'Skeleton overlay', hint: 'Show bone connections for rigged meshes.' },
    },
    camera: {
      fov: { label: 'Camera FOV', hint: 'Perspective field of view in degrees.' },
      shadow: {
        label: 'Shadow quality',
        hint: 'Larger shadow maps are sharper but slower.',
        low: 'Low (512)',
        medium: 'Medium (1024)',
        high: 'High (2048)',
      },
    },
    export: {
      label: 'Format',
      hint: 'Choose a preset, then export the current scene.',
      glb: 'GLB',
      obj: 'OBJ',
      ts: 'TS',
      action: (format: string) => `Export ${format}`,
      busy: 'Exporting…',
    },
  },
  messages: {
    building: 'Building scene from script…',
    buildBusy: 'A build is already running.',
    built: (sourceName: string, durationMs: number, triangles: number, bones: number, clips: number) =>
      `Built ${sourceName} in ${durationMs} ms — ${triangles.toLocaleString('en-US')} triangles, ${plural(bones, 'bone')}, ${plural(clips, 'clip')}.`,
    buildFailedRolledBack: 'Build failed — restored the last good model.',
    buildFailedSceneKept: 'Build failed — the current scene was left untouched.',
    buildFailedCleared: 'Build failed — the scene was cleared.',
    demoRestored: 'Restored the built-in Spark demo.',
    templateLoaded: (name: string) => `Loaded template: ${name}.`,
    exportEmpty: 'Nothing to export: the scene is empty.',
    undo: 'Undid last change.',
    redo: 'Redid last change.',
    copied: (name: string) => `Copied ${name}.`,
    pasted: (name: string) => `Pasted ${name}.`,
    deleted: (name: string) => `Deleted ${name}.`,
    selectionCleared: 'Selection cleared.',
    framed: (name: string) => `Framed ${name}.`,
    framedScene: 'Framed the whole scene.',
    selectionChipTitle: (name: string) => `Selected: ${name}`,
    selectionStatus: (name: string) => `Selected · ${name}`,
    selected: (name: string, kind: string) => `Selected ${name} · ${kind}.`,
    kinds: {
      skinned: 'Skinned mesh',
      mesh: 'Mesh',
      bone: 'Bone',
    },
    modeActive: (label: string) => `${label} tool active.`,
    viewChanged: (label: string) => `Camera: ${label} view.`,
    wireframe: (enabled: boolean) => `Wireframe ${enabled ? 'enabled' : 'disabled'}.`,
    skeleton: (enabled: boolean) => `Skeleton overlay ${enabled ? 'shown' : 'hidden'}.`,
    selfCheckPassed: (errors: number, warnings: number) =>
      `Self-check passed — ${errors} errors, ${warnings} warnings.`,
    selfCheckFailed: (errors: number, warnings: number) =>
      `Self-check found issues — ${errors} errors, ${warnings} warnings.`,
    physicsPreview: (enabled: boolean) =>
      `Physics preview ${enabled ? 'enabled · gravity + ground collision active' : 'disabled'}.`,
    grid: (enabled: boolean) => `Grid ${enabled ? 'shown' : 'hidden'}.`,
    axes: (enabled: boolean) => `Axes ${enabled ? 'shown' : 'hidden'}.`,
    fov: (value: number) => `Camera FOV set to ${value}°.`,
    shadowQuality: (label: string) => `Shadow quality set to ${label}.`,
    theme: (label: string) => `Theme set to ${label}.`,
    exportPreset: (format: string) => `Export preset set to ${format}.`,
    exporting: (format: string) => `Exporting ${format.toUpperCase()}…`,
    exported: (filename: string, size: string, clipNote: string) =>
      `Exported ${filename} (${size})${clipNote}.`,
    exportedToast: (filename: string, size: string) => `Exported ${filename} · ${size}`,
    opened: (name: string) => `Opened ${name}.`,
    openedToast: (name: string) => `Opened ${name}`,
    themeAuto: (resolved: string) => `Theme set to Auto (${resolved}).`,
    exportedClipNote: (clips: string[]) => (clips.length > 0 ? ` · clips: ${clips.join(', ')}` : ''),
    exportFailed: (message: string) => `Export failed: ${message}`,
    openingFile: (name: string) => `Opening ${name}…`,
    imported: (name: string, objects: number, triangles: number, clips: number) =>
      `Imported ${name} — ${plural(objects, 'object')}, ${triangles.toLocaleString('en-US')} triangles${clips > 0 ? `, ${plural(clips, 'clip')}` : ''}.`,
    importedToast: (name: string) => `Imported ${name}`,
    importFailed: (message: string) => `Import failed: ${message}`,
    unsupportedFile: (name: string) =>
      `Unsupported file type: ${name}. Open .ts, .js, .glb, .gltf, or .obj.`,
    fileReadFailed: (name: string) => `Could not read ${name}.`,
    unknownError: 'Unknown error.',
    buildFailedError: 'Unknown build error.',
    restoreFailed: 'Could not restore that history entry.',
  },
  errors: {
    compilePrefix: (name: string) => `Compile error in ${name}: `,
    builderMustExport: 'Builder script must `export default async function (ctx) { ... }`.',
    requireHint:
      ' (builder scripts cannot import runtime modules; use the injected studio, THREE, geo, mat, csg, rig, anim)',
    missingMount: 'Missing #app mount point.',
    initFailed: 'Failed to initialize the studio:',
  },
} as const;
