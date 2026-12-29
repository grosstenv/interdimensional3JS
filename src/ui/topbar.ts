import type { ExportFormat } from '../engine';
import type { CameraView, TransformMode } from './viewport';

export interface TopbarStats {
  objects: number;
  triangles: number;
  bones: number;
  clips: number;
}

export interface TopbarHandlers {
  onMode: (mode: TransformMode) => void;
  onView: (view: CameraView) => void;
  onWireframe: (enabled: boolean) => void;
  onSkeleton: (enabled: boolean) => void;
  onExport: (format: ExportFormat) => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
}

const ICON = {
  cube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6 20.4 7.3v9.4L12 21.4 3.6 16.7V7.3L12 2.6Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m3.9 7.5 8.1 4.7 8.1-4.7M12 12.2v8.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12" cy="12.2" r="1.4" fill="currentColor"/></svg>',
  code: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5.4 4.4-3.2 3.6 3.2 3.6M10.6 4.4l3.2 3.6-3.2 3.6M9 2.8 7 13.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  move: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8v12.4M1.8 8h12.4M8 1.8 6.2 3.6M8 1.8l1.8 1.8M8 14.2l-1.8-1.8M8 14.2l1.8-1.8M1.8 8l1.8-1.8M1.8 8l1.8 1.8M14.2 8l-1.8-1.8M14.2 8l-1.8 1.8" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  rotate: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12.9 5.9A5.5 5.5 0 1 0 13.4 9.7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M13.3 2.6v3.5H9.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  scale: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2.5H2.5V6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/><rect x="5.6" y="5.6" width="4.8" height="4.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  perspective: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8 13.6 5v6L8 14.2 2.4 11V5L8 1.8Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M2.6 5.1 8 8.1l5.4-3M8 8.1v5.9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  front: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.6 8h4.8M8 5.6v4.8" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></svg>',
  side: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.6" y="3" width="6.8" height="10" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 5.4v5.2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></svg>',
  top: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 13.8 8 8 13.8 2.2 8 8 2.2Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5.6 8h4.8M8 5.6v4.8" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></svg>',
  wireframe: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.2 8h11.6M8 2.2c2.2 2.2 2.2 9.4 0 11.6M8 2.2c-2.2 2.2-2.2 9.4 0 11.6" fill="none" stroke="currentColor" stroke-width="1.15"/></svg>',
  skeleton: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4" cy="12" r="1.9" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="12" cy="4" r="1.9" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="m5.4 10.6 5.2-5.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  download: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v7.6m0 0 2.9-2.9M8 9.6 5.1 6.7M2.6 11.2v1.5c0 .65.53 1.2 1.2 1.2h8.4c.67 0 1.2-.55 1.2-1.2v-1.5" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  reset: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.8 2.8v3.8h3.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.3 6.3A5.3 5.3 0 1 1 8 13.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  undo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.6 3.6 2.4 6.8l3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.8 6.8h6.1a4.1 4.1 0 0 1 0 8.2H6.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  redo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10.4 3.6 3.2 3.2-3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.2 6.8H7.1a4.1 4.1 0 0 0 0 8.2h2.7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
} as const;

function integer(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

/** Application header: brand, scene context, stats, transform/camera tools, helpers, exports. */
export class Topbar {
  private readonly root: HTMLElement;
  private readonly stats: Record<keyof TopbarStats, HTMLElement>;
  private readonly modeButtons: HTMLButtonElement[];
  private readonly viewButtons: HTMLButtonElement[];
  private readonly wireframeButton: HTMLButtonElement;
  private readonly skeletonButton: HTMLButtonElement;
  private readonly exportButtons: HTMLButtonElement[];
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly sourceEl: HTMLElement;
  private busy: ExportFormat | null = null;
  private canExport = false;

  constructor(container: HTMLElement, handlers: TopbarHandlers) {
    container.innerHTML = `
      <header class="topbar">
        <div class="brand" title="interdimensionalJS Studio">
          <span class="brand-mark">${ICON.cube}</span>
          <div class="brand-text">
            <span class="brand-name">interdimensional<span class="brand-js">JS</span></span>
            <span class="brand-sub">Studio</span>
          </div>
        </div>
        <span class="topbar-divider" aria-hidden="true"></span>
        <div class="scene-chip" title="Active builder script">${ICON.code}<span class="scene-source">untitled.ts</span></div>
        <div class="topbar-stats" aria-label="Scene statistics">
          <div class="topbar-stat"><b data-stat="objects">0</b><span>Objects</span></div>
          <div class="topbar-stat"><b data-stat="triangles">0</b><span>Triangles</span></div>
          <div class="topbar-stat"><b data-stat="bones">0</b><span>Bones</span></div>
          <div class="topbar-stat"><b data-stat="clips">0</b><span>Clips</span></div>
        </div>
        <div class="toolbar">
          <div class="segmented history-group" role="group" aria-label="History">
            <button class="tool-btn history-btn" type="button" data-history="undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled>${ICON.undo}</button>
            <button class="tool-btn history-btn" type="button" data-history="redo" title="Redo (Ctrl+Y)" aria-label="Redo" disabled>${ICON.redo}</button>
          </div>
          <div class="segmented" role="group" aria-label="Transform tools">
            <button class="tool-btn" type="button" data-mode="translate" title="Move tool (W)" aria-pressed="false">${ICON.move}<span class="tool-text">Move</span></button>
            <button class="tool-btn" type="button" data-mode="rotate" title="Rotate tool (E)" aria-pressed="false">${ICON.rotate}<span class="tool-text">Rotate</span></button>
            <button class="tool-btn" type="button" data-mode="scale" title="Scale tool (R)" aria-pressed="false">${ICON.scale}<span class="tool-text">Scale</span></button>
          </div>
          <div class="segmented" role="group" aria-label="Camera views">
            <button class="tool-btn" type="button" data-view="perspective" title="Perspective view" aria-pressed="false">${ICON.perspective}<span class="tool-text">Persp</span></button>
            <button class="tool-btn" type="button" data-view="front" title="Front view" aria-pressed="false">${ICON.front}<span class="tool-text">Front</span></button>
            <button class="tool-btn" type="button" data-view="side" title="Side view" aria-pressed="false">${ICON.side}<span class="tool-text">Side</span></button>
            <button class="tool-btn" type="button" data-view="top" title="Top view" aria-pressed="false">${ICON.top}<span class="tool-text">Top</span></button>
          </div>
          <div class="segmented segmented--helpers" role="group" aria-label="Viewport helpers">
            <button class="tool-btn toggle-btn" type="button" data-toggle="wireframe" title="Toggle wireframe overlay" aria-pressed="false">${ICON.wireframe}<span class="tool-text">Wire</span></button>
            <button class="tool-btn toggle-btn" type="button" data-toggle="skeleton" title="Toggle skeleton overlay" aria-pressed="false">${ICON.skeleton}<span class="tool-text">Bones</span></button>
          </div>
          <div class="export-group" role="group" aria-label="Export scene">
            <span class="export-label">${ICON.download}<span>Export</span></span>
            <button class="export-btn" type="button" data-export="glb" title="Export binary glTF with skeleton and animation clips">GLB</button>
            <button class="export-btn" type="button" data-export="obj" title="Export Wavefront OBJ at the current pose">OBJ</button>
            <button class="export-btn" type="button" data-export="ts" title="Export standalone Three.js TypeScript module">TS</button>
            <button class="icon-button reset-button" type="button" title="Restore the built-in Spark demo" aria-label="Restore built-in demo">${ICON.reset}</button>
          </div>
        </div>
      </header>`;

    this.root = container.querySelector('.topbar') as HTMLElement;
    this.sourceEl = container.querySelector('.scene-source') as HTMLElement;
    this.stats = {
      objects: container.querySelector('[data-stat="objects"]') as HTMLElement,
      triangles: container.querySelector('[data-stat="triangles"]') as HTMLElement,
      bones: container.querySelector('[data-stat="bones"]') as HTMLElement,
      clips: container.querySelector('[data-stat="clips"]') as HTMLElement,
    };
    this.modeButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-mode]'));
    this.viewButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-view]'));
    this.wireframeButton = container.querySelector('[data-toggle="wireframe"]') as HTMLButtonElement;
    this.skeletonButton = container.querySelector('[data-toggle="skeleton"]') as HTMLButtonElement;
    this.exportButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-export]'));
    this.undoButton = container.querySelector('[data-history="undo"]') as HTMLButtonElement;
    this.redoButton = container.querySelector('[data-history="redo"]') as HTMLButtonElement;

    for (const button of this.modeButtons) {
      button.addEventListener('click', () => {
        const mode = button.dataset.mode as TransformMode;
        this.setMode(mode);
        handlers.onMode(mode);
      });
    }
    for (const button of this.viewButtons) {
      button.addEventListener('click', () => {
        const view = button.dataset.view as CameraView;
        this.setView(view);
        handlers.onView(view);
      });
    }
    this.wireframeButton.addEventListener('click', () => {
      const enabled = this.wireframeButton.getAttribute('aria-pressed') !== 'true';
      this.setWireframe(enabled);
      handlers.onWireframe(enabled);
    });
    this.skeletonButton.addEventListener('click', () => {
      const enabled = this.skeletonButton.getAttribute('aria-pressed') !== 'true';
      this.setSkeleton(enabled);
      handlers.onSkeleton(enabled);
    });
    for (const button of this.exportButtons) {
      button.dataset.label = button.textContent ?? '';
      button.addEventListener('click', () => {
        if (button.disabled) return;
        handlers.onExport(button.dataset.export as ExportFormat);
      });
    }
    (container.querySelector('.reset-button') as HTMLButtonElement).addEventListener('click', () => {
      handlers.onReset();
    });
    this.undoButton.addEventListener('click', () => {
      if (!this.undoButton.disabled) handlers.onUndo();
    });
    this.redoButton.addEventListener('click', () => {
      if (!this.redoButton.disabled) handlers.onRedo();
    });
  }

  setSource(name: string): void {
    this.sourceEl.textContent = name || 'untitled';
    this.sourceEl.title = name || 'untitled';
  }

  setStats(stats: TopbarStats): void {
    this.stats.objects.textContent = integer(stats.objects);
    this.stats.triangles.textContent = integer(stats.triangles);
    this.stats.bones.textContent = integer(stats.bones);
    this.stats.clips.textContent = integer(stats.clips);
  }

  setMode(mode: TransformMode): void {
    for (const button of this.modeButtons) {
      const active = button.dataset.mode === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  setView(view: CameraView): void {
    for (const button of this.viewButtons) {
      const active = button.dataset.view === view;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  setWireframe(enabled: boolean): void {
    this.wireframeButton.classList.toggle('is-active', enabled);
    this.wireframeButton.setAttribute('aria-pressed', String(enabled));
  }

  setSkeleton(enabled: boolean): void {
    this.skeletonButton.classList.toggle('is-active', enabled);
    this.skeletonButton.setAttribute('aria-pressed', String(enabled));
  }

  setHistory(canUndo: boolean, canRedo: boolean): void {
    this.undoButton.disabled = !canUndo;
    this.redoButton.disabled = !canRedo;
    this.undoButton.setAttribute('aria-disabled', String(!canUndo));
    this.redoButton.setAttribute('aria-disabled', String(!canRedo));
  }

  /** Enables export buttons only when a model exists and no export is running. */
  setCanExport(canExport: boolean): void {
    this.canExport = canExport;
    this.syncExportButtons();
  }

  /** Shows a busy label on the active export format while it is being generated. */
  setBusy(format: ExportFormat | null): void {
    this.busy = format;
    this.root.classList.toggle('is-exporting', format !== null);
    for (const button of this.exportButtons) {
      const active = button.dataset.export === format;
      button.classList.toggle('is-busy', active);
      button.textContent = active ? '···' : (button.dataset.label ?? '');
    }
    this.syncExportButtons();
  }

  private syncExportButtons(): void {
    for (const button of this.exportButtons) {
      button.disabled = !this.canExport || this.busy !== null;
    }
  }
}
