import * as THREE from 'three';
import { EXPORT_EXTENSIONS, Studio, exportScene, type ExportFormat, type SceneExport } from '../engine';
import { ScriptEditor } from './editor';
import { HierarchyPanel } from './hierarchy';
import { HistoryStack, captureScene, cloneObjectSubtree, cloneScene, type HistoryEntry } from './history';
import { InspectorPanel } from './inspector';
import { SettingsPanel, type ShadowQuality, type SettingsState } from './settings';
import { UI } from './strings';
import { ThemeController, type ThemeMode } from './theme';
import { DEFAULT_TEMPLATE, findTemplate } from './templates';
import { TimelinePanel } from './timeline';
import { Topbar } from './topbar';
import { Viewport, type CameraView, type TransformMode } from './viewport';

const DEMO_SOURCE_NAME = DEFAULT_TEMPLATE.filename;

const MIME_TYPES: Record<ExportFormat, string> = {
  glb: 'model/gltf-binary',
  obj: 'text/plain',
  ts: 'text/typescript',
};

export interface RunResult {
  ok: boolean;
  durationMs: number;
  error?: string;
  outcome: 'built' | 'rolled-back' | 'scene-kept' | 'cleared';
}

export interface ExportRequestOptions {
  /** Name used for the download / metadata filename. */
  filename?: string;
  /** Export only this named clip (GLB and standalone TS). */
  clip?: string;
  /** Bake procedural and customShader materials into PBR textures before GLB export. */
  bakeTextures?: boolean;
  /** Baked texture resolution in pixels (default 512). */
  bakeSize?: number;
  /** Bake secondary physics simulation into keyframe tracks (GLB only). */
  bakePhysics?: boolean;
  /** Trigger a browser download immediately after encoding. */
  download?: boolean;
}

export interface StudioAppOptions {
  /** Replace the built-in example script. Defaults to the bundled Spark robot. */
  initialCode?: string;
  initialSource?: string;
}

type StatusTone = 'ready' | 'busy' | 'info' | 'error';

interface ObjectClipboard {
  object: THREE.Object3D;
  parent: THREE.Object3D | null;
}

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message || String(error) : String(error);
  return raw.replace(/\n{3,}/g, '\n\n').trim() || UI.messages.buildFailedError;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

function decodeBase64(data: string): ArrayBuffer {
  const binary = atob(data);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return buffer;
}

/**
 * Full studio application: script editor, live 3D viewport, hierarchy,
 * inspector, animation timeline, exports, file import, settings, and status feedback.
 * Exposes its panels and methods so the agent bridge can drive the same instance.
 */
export class StudioApp {
  readonly studio = new Studio();
  readonly viewport: Viewport;
  readonly editor: ScriptEditor;
  readonly hierarchy: HierarchyPanel;
  readonly inspector: InspectorPanel;
  readonly timeline: TimelinePanel;
  readonly topbar: Topbar;
  readonly settings: SettingsPanel;
  readonly theme = new ThemeController();

  private readonly container: HTMLElement;
  private readonly statusbar: HTMLElement;
  private readonly statusText: HTMLElement;
  private readonly statusSelection: HTMLElement;
  private readonly viewChipLabel: HTMLElement;
  private readonly selectionChip: HTMLElement;
  private readonly emptyOverlay: HTMLElement;
  private readonly toastStack: HTMLElement;
  private readonly fileInput: HTMLInputElement;
  private readonly initialCode: string;
  private readonly initialSource: string;
  private sourceName: string;
  private currentView: CameraView = 'perspective';
  private exportFormat: ExportFormat = 'glb';
  private lastGood: { code: string; source: string } | null = null;
  private selected: THREE.Object3D | null = null;
  private readonly history = new HistoryStack();
  private clipboard: ObjectClipboard | null = null;
  private running = false;
  private exportBusy: ExportFormat | null = null;
  private disposed = false;

  constructor(container: HTMLElement, options: StudioAppOptions = {}) {
    this.container = container;
    this.theme.init();
    this.initialCode = options.initialCode ?? DEFAULT_TEMPLATE.source;
    this.initialSource = options.initialSource ?? DEMO_SOURCE_NAME;
    this.sourceName = this.initialSource;

    container.innerHTML = `
      <div class="studio-shell">
        <div id="topbar-host" class="topbar-host"></div>
        <main class="workspace">
          <aside class="left-dock" aria-label="${UI.app.aria.editor}">
            <div id="editor-host"></div>
          </aside>
          <section class="viewport-dock" aria-label="${UI.app.aria.viewport}">
            <div id="viewport-host" class="viewport-host"></div>
            <div class="viewport-hud viewport-hud--top">
              <span class="view-chip">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.8 13.6 5v6L8 14.2 2.4 11V5L8 1.8Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M2.6 5.1 8 8.1l5.4-3M8 8.1v5.9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>
                <span class="view-chip-label">${UI.app.viewLabels.perspective}</span>
              </span>
              <span class="selection-chip" hidden></span>
            </div>
            <div class="viewport-empty" hidden>
              <div class="viewport-empty-card">
                <div class="viewport-empty-icon">
                  <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M12 2.6 20.4 7.3v9.4L12 21.4 3.6 16.7V7.3L12 2.6Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m3.9 7.5 8.1 4.7 8.1-4.7M12 12.2v8.9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
                </div>
                <strong>${UI.app.empty.title}</strong>
                <span>${UI.app.empty.hint}</span>
              </div>
            </div>
            <div class="viewport-hud viewport-hud--bottom">
              <span class="hint-chip"><kbd>${UI.app.hint.drag}</kbd> ${UI.app.hint.orbit} <i>${UI.app.hint.dot}</i> <kbd>${UI.app.hint.pan}</kbd> ${UI.app.hint.panAction} <i>${UI.app.hint.dot}</i> <kbd>${UI.app.hint.zoom}</kbd> ${UI.app.hint.zoomAction} <i>${UI.app.hint.dot}</i> <kbd>${UI.app.hint.click}</kbd> ${UI.app.hint.select}</span>
            </div>
          </section>
          <aside class="right-dock" aria-label="${UI.app.aria.scenePanels}">
            <div id="hierarchy-host"></div>
            <div id="inspector-host"></div>
            <div id="timeline-host"></div>
          </aside>
        </main>
        <footer class="statusbar" data-tone="busy" role="status" aria-live="polite">
          <div class="status-message"><span class="status-dot"></span><span class="status-text">${UI.app.initialStatus}</span></div>
          <div class="status-right">
            <span class="status-selection"></span>
            <span class="status-sep" aria-hidden="true"></span>
            <span class="status-engine">${UI.app.enginePrefix}${THREE.REVISION}</span>
          </div>
        </footer>
        <div id="settings-host"></div>
        <input id="file-open-input" class="file-open-input" type="file" accept="${UI.app.fileAccept}" aria-label="${UI.app.fileInputAria}" hidden />
        <div class="toast-stack" aria-live="polite"></div>
      </div>`;

    this.statusbar = this.require('.statusbar');
    this.statusText = this.require('.status-text');
    this.statusSelection = this.require('.status-selection');
    this.viewChipLabel = this.require('.view-chip-label');
    this.selectionChip = this.require('.selection-chip');
    this.emptyOverlay = this.require('.viewport-empty');
    this.toastStack = this.require('.toast-stack');
    this.fileInput = this.require('#file-open-input');

    this.editor = new ScriptEditor(this.require('#editor-host'), {
      onRun: () => {
        void this.runScript();
      },
    });
    this.editor.setSourceName(this.sourceName);

    this.viewport = new Viewport(this.require('#viewport-host'));
    this.viewport.applyTheme();
    this.hierarchy = new HierarchyPanel(this.require('#hierarchy-host'), {
      onSelect: (object) => this.handleUserSelect(object),
      onFrame: (object) => this.handleUserSelect(object, true),
    });
    this.inspector = new InspectorPanel(this.require('#inspector-host'), {
      onEdited: (object) => {
        if (object === this.selected) this.viewport.setSelected(object);
      },
      onEditCommit: () => {
        this.pushHistory();
      },
      runSelfCheck: () => this.studio.selfCheck(),
    });
    this.timeline = new TimelinePanel(this.require('#timeline-host'), {
      onSelectIKTarget: (object) => this.selectObject(object),
      onBakePhysics: () => {
        this.pushHistory();
        this.setStatus('Physics baked into animation clips', 'info');
      },
    });
    const initialSettings: SettingsState = {
      theme: this.theme.getMode(),
      gridVisible: this.viewport.isGridVisible(),
      axesVisible: this.viewport.isAxesVisible(),
      wireframe: this.viewport.getWireframe(),
      skeleton: this.viewport.isSkeletonVisible(),
      fov: this.viewport.getFov(),
      shadowQuality: this.viewport.getShadowQuality(),
      exportFormat: this.exportFormat,
    };
    this.settings = new SettingsPanel(this.require('#settings-host'), initialSettings, {
      onTheme: (mode) => {
        this.setTheme(mode);
      },
      onGridVisible: (enabled) => this.setGridVisible(enabled),
      onAxesVisible: (enabled) => this.setAxesVisible(enabled),
      onWireframe: (enabled) => this.setWireframe(enabled),
      onSkeleton: (enabled) => this.setSkeleton(enabled),
      onFov: (value) => this.setFov(value),
      onShadowQuality: (quality) => this.setShadowQuality(quality),
      onExport: (format) => {
        void this.handleExport(format);
      },
      onExportFormat: (format) => this.setExportFormat(format),
    });
    this.topbar = new Topbar(this.require('#topbar-host'), {
      onMode: (mode) => this.setMode(mode),
      onView: (view) => this.setView(view),
      onUndo: () => {
        this.undo();
      },
      onRedo: () => {
        this.redo();
      },
      onOpen: () => this.openFilePicker(),
      onSettings: () => this.settings.toggle(),
      onReset: () => {
        void this.resetDemo();
      },
      onTemplate: (id) => {
        void this.loadTemplate(id);
      },
    });

    this.theme.onChange = (mode, resolved) => {
      this.viewport.applyTheme();
      this.settings.setTheme(mode);
      const label = mode === 'auto' ? UI.messages.themeAuto(UI.settings.theme[resolved]) : UI.messages.theme(UI.settings.theme[mode]);
      this.setStatus(label, 'info');
    };

    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      this.fileInput.value = '';
      if (file) void this.openFile(file);
    });

    this.viewport.onPick = (object) => this.handleUserSelect(object);
    this.viewport.onTransform = (object) => {
      if (object === this.selected) this.inspector.refreshTransform();
    };
    this.viewport.onTransformEnd = () => {
      this.pushHistory();
    };
    this.viewport.onFrame = (delta) => this.timeline.update(delta);
    this.studio.onChange = (studio) => this.handleSceneChange(studio);

    window.addEventListener('keydown', this.handleKeyDown);
  }

  /** Loads the initial script and builds the scene. */
  async init(): Promise<RunResult> {
    this.editor.setCode(this.initialCode);
    this.editor.setSourceName(this.initialSource);
    this.sourceName = this.initialSource;
    this.topbar.setSource(this.initialSource);
    this.topbar.setMode('translate');
    this.topbar.setView('perspective');
    this.topbar.setHistory(false, false);
    this.updateEmptyState();
    return this.runScript();
  }

  /**
   * Compiles and runs a builder script. Compile errors leave the scene alone.
   * Runtime errors clear the generated content and roll back to the last good
   * build when one exists, while the failing code stays in the editor.
   */
  async runScript(
    code: string = this.editor.getCode(),
    sourceName: string = this.sourceName,
  ): Promise<RunResult> {
    if (this.running) {
      return { ok: false, durationMs: 0, error: UI.messages.buildBusy, outcome: 'scene-kept' };
    }
    if (code !== this.editor.getCode() || sourceName !== this.sourceName) {
      this.editor.setCode(code);
      this.sourceName = sourceName;
      this.editor.setSourceName(sourceName);
    }

    this.running = true;
    this.editor.setStatus('running', UI.editor.status.building);
    this.setStatus(UI.messages.building, 'busy');
    const revisionBefore = this.studio.revision;
    const started = performance.now();

    try {
      await this.studio.runScript(code, sourceName);
      const durationMs = Math.round(performance.now() - started);
      this.lastGood = { code, source: sourceName };
      const scene = this.studio.describe();
      this.editor.setStatus('ok', UI.editor.status.built(durationMs));
      this.setStatus(
        UI.messages.built(
          sourceName,
          durationMs,
          scene.stats.triangles,
          scene.stats.bones,
          scene.clips.length,
        ),
        'ready',
      );
      this.pushHistory();
      return { ok: true, durationMs, outcome: 'built' };
    } catch (error) {
      const durationMs = Math.round(performance.now() - started);
      const errorText = errorMessage(error);
      const sceneChanged = this.studio.revision !== revisionBefore;
      let outcome: RunResult['outcome'] = sceneChanged ? 'cleared' : 'scene-kept';

      if (sceneChanged && this.lastGood && (this.lastGood.code !== code || this.lastGood.source !== sourceName)) {
        try {
          await this.studio.runScript(this.lastGood.code, this.lastGood.source);
          outcome = 'rolled-back';
        } catch {
          this.lastGood = null;
          outcome = 'cleared';
        }
      } else if (sceneChanged && this.lastGood) {
        // The same source just failed on a re-run; no distinct snapshot to restore.
        this.lastGood = null;
      }

      const suffix =
        outcome === 'rolled-back'
          ? UI.editor.status.errorSuffixRolledBack
          : outcome === 'scene-kept'
            ? UI.editor.status.errorSuffixSceneKept
            : '';
      const label =
        outcome === 'rolled-back'
          ? UI.editor.status.failedRolledBack
          : outcome === 'scene-kept'
            ? UI.editor.status.failedSceneKept
            : UI.editor.status.failed;
      this.editor.setStatus('error', label, `${errorText}${suffix}`);
      this.setStatus(
        outcome === 'rolled-back'
          ? UI.messages.buildFailedRolledBack
          : outcome === 'scene-kept'
            ? UI.messages.buildFailedSceneKept
            : UI.messages.buildFailedCleared,
        'error',
      );
      this.updateEmptyState();
      return { ok: false, durationMs, error: errorText, outcome };
    } finally {
      this.running = false;
    }
  }

  /**
   * Loads a built-in example template into the editor and rebuilds the scene.
   * Returns a scene-kept failure when the id is unknown or a build is running.
   */
  async loadTemplate(id: string): Promise<RunResult> {
    const template = findTemplate(id);
    if (!template) {
      const error = `Unknown template: ${id}`;
      this.setStatus(error, 'error');
      return { ok: false, durationMs: 0, error, outcome: 'scene-kept' };
    }
    if (this.running) {
      return { ok: false, durationMs: 0, error: UI.messages.buildBusy, outcome: 'scene-kept' };
    }
    this.editor.setCode(template.source);
    this.sourceName = template.filename;
    this.editor.setSourceName(template.filename);
    const result = await this.runScript(template.source, template.filename);
    if (result.ok) {
      this.topbar.setTemplate(template.id);
      this.topbar.setView('perspective');
      this.setView('perspective', false);
      this.showToast(UI.messages.templateLoaded(template.label), 'info');
    }
    return result;
  }

  /** Restores the built-in Spark demo and frames it in perspective view. */
  async resetDemo(): Promise<RunResult> {
    if (this.running) {
      return { ok: false, durationMs: 0, error: UI.messages.buildBusy, outcome: 'scene-kept' };
    }
    this.editor.setCode(this.initialCode);
    this.sourceName = this.initialSource;
    this.editor.setSourceName(this.initialSource);
    const result = await this.runScript(this.initialCode, this.initialSource);
    if (result.ok) {
      this.topbar.setView('perspective');
      this.setView('perspective', false);
      this.showToast(UI.messages.demoRestored, 'info');
    }
    return result;
  }

  /**
   * Exports the current asset. Pure encoding unless `download` is set, so the
   * CLI / agent bridge can reuse it and write the returned payload itself.
   */
  async exportCurrent(format: ExportFormat, options: ExportRequestOptions = {}): Promise<SceneExport> {
    const scene = this.studio.describe();
    if (scene.stats.objects === 0) throw new Error(UI.messages.exportEmpty);
    const base =
      (this.studio.sourceName || 'model')
        .replace(/\.[^.]+$/, '')
        .replace(/[^A-Za-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'model';
    const filename = options.filename ?? `${base}.${EXPORT_EXTENSIONS[format]}`;
    const result = await exportScene(this.studio.root, this.studio.clips, format, {
      clip: options.clip,
      filename,
      ...(options.bakeTextures !== undefined ? { bakeTextures: options.bakeTextures } : {}),
      ...(options.bakeSize !== undefined ? { bakeSize: options.bakeSize } : {}),
      ...(options.bakePhysics !== undefined ? { bakePhysics: options.bakePhysics } : {}),
    });
    if (options.download) this.downloadExport(result);
    return result;
  }

  /** Current camera preset, tracked from the topbar and agent commands. */
  getView(): CameraView {
    return this.currentView;
  }

  /** Currently selected scene object, if any. */
  getSelected(): THREE.Object3D | null {
    return this.selected;
  }

  /** Restores the previous history snapshot. Returns false when nothing to undo. */
  undo(): boolean {
    if (this.running) return false;
    const entry = this.history.undo();
    if (!entry) return false;
    this.restoreHistoryEntry(entry, UI.messages.undo);
    return true;
  }

  /** Restores the next history snapshot. Returns false when nothing to redo. */
  redo(): boolean {
    if (this.running) return false;
    const entry = this.history.redo();
    if (!entry) return false;
    this.restoreHistoryEntry(entry, UI.messages.redo);
    return true;
  }

  /** Opens the hidden file picker used by the Open button and Ctrl/Cmd+O. */
  openFilePicker(): void {
    this.fileInput.value = '';
    this.fileInput.click();
  }

  /** Opens a user-selected script or 3D model file. */
  async openFile(file: File): Promise<void> {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (extension === 'ts' || extension === 'js') {
      await this.openScriptFile(file);
      return;
    }
    if (extension === 'glb' || extension === 'gltf' || extension === 'obj') {
      await this.importModelFile(file, extension);
      return;
    }
    const message = UI.messages.unsupportedFile(file.name);
    this.setStatus(message, 'error');
    this.showToast(message, 'error');
  }

  /** Unbinds listeners and releases the WebGL context. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.history.clear();
    this.theme.dispose();
    this.settings.destroy();
    window.removeEventListener('keydown', this.handleKeyDown);
    this.studio.onChange = undefined;
    this.editor.destroy();
    this.viewport.dispose();
    this.container.replaceChildren();
  }

  private async openScriptFile(file: File): Promise<void> {
    if (this.running) {
      this.setStatus(UI.messages.buildBusy, 'error');
      return;
    }
    this.setStatus(UI.messages.openingFile(file.name), 'busy');
    try {
      const code = await file.text();
      const result = await this.runScript(code, file.name);
      if (result.ok) {
        this.showToast(UI.messages.openedToast(file.name), 'success');
      }
    } catch (error) {
      const message = errorMessage(error);
      this.setStatus(message, 'error');
      this.showToast(message, 'error');
    }
  }

  private async importModelFile(file: File, extension: string): Promise<void> {
    this.setStatus(UI.messages.openingFile(file.name), 'busy');
    try {
      let object: THREE.Object3D;
      let clips: THREE.AnimationClip[] = [];
      if (extension === 'obj') {
        const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
        object = new OBJLoader().parse(await file.text());
      } else {
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        const loader = new GLTFLoader();
        const data = extension === 'gltf' ? await file.text() : await file.arrayBuffer();
        const gltf = await loader.parseAsync(data, '');
        object = gltf.scene;
        clips = gltf.animations;
      }
      const baseName = file.name.replace(/\.[^.]+$/, '') || file.name;
      if (!object.name || /^(Scene|Group|Object3D)$/.test(object.name)) object.name = baseName;
      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      this.studio.importAsset(object, clips, file.name);
      this.pushHistory();
      const scene = this.studio.describe();
      this.setStatus(
        UI.messages.imported(file.name, scene.stats.objects, scene.stats.triangles, scene.clips.length),
        'ready',
      );
      this.showToast(UI.messages.importedToast(file.name), 'success');
    } catch (error) {
      const message = UI.messages.importFailed(errorMessage(error));
      this.setStatus(message, 'error');
      this.showToast(message, 'error');
    }
  }

  private require<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = this.container.querySelector<T>(selector);
    if (!element) throw new Error(`Studio shell is missing required element: ${selector}`);
    return element;
  }

  private handleSceneChange(studio: Studio): void {
    this.inspector.resetSelfCheck();
    this.selectObject(null);
    this.viewport.setAsset(studio.root, true);
    this.hierarchy.setRoot(studio.root);
    this.timeline.attach(studio.root, studio.clips);

    const scene = studio.describe();
    this.topbar.setSource(studio.sourceName);
    this.topbar.setStats({
      objects: scene.stats.objects,
      triangles: scene.stats.triangles,
      bones: scene.stats.bones,
      clips: scene.clips.length,
    });
    this.settings.setCanExport(scene.stats.objects > 0);
    this.updateEmptyState();
  }

  private updateEmptyState(): void {
    const empty = this.studio.describe().stats.objects === 0;
    this.emptyOverlay.hidden = !empty;
  }

  private pushHistory(): void {
    const entry: HistoryEntry = {
      code: this.editor.getCode(),
      sourceName: this.sourceName,
      sceneSource: this.studio.sourceName,
      scene: captureScene(this.studio.root, this.studio.clips),
    };
    this.history.push(entry);
    this.syncHistoryControls();
  }

  private syncHistoryControls(): void {
    this.topbar.setHistory(this.history.canUndo, this.history.canRedo);
  }

  private restoreHistoryEntry(entry: HistoryEntry, message: string): void {
    this.editor.setCode(entry.code);
    this.sourceName = entry.sourceName;
    this.editor.setSourceName(entry.sourceName);
    this.lastGood = { code: entry.code, source: entry.sourceName };
    this.studio.sourceName = entry.sceneSource ?? entry.sourceName;
    const scene = cloneScene(entry.scene);
    this.studio.setContent(scene.root, scene.clips);
    this.syncHistoryControls();
    this.setStatus(message, 'info');
  }

  private uniqueObjectName(name: string): string {
    const base = name.replace(/\s+Copy(?:\s+\d+)?$/i, '').trim() || 'Object';
    let candidate = `${base} Copy`;
    let suffix = 2;
    while (this.studio.root.getObjectByName(candidate)) {
      candidate = `${base} Copy ${suffix++}`;
    }
    return candidate;
  }

  private copySelection(): void {
    if (!this.selected) return;
    const parent = this.selected.parent && this.isInAsset(this.selected.parent) ? this.selected.parent : null;
    this.clipboard = { object: cloneObjectSubtree(this.selected, true), parent };
    const name = this.selected.name || this.selected.type;
    this.setStatus(UI.messages.copied(name), 'info');
  }

  private pasteClipboard(): void {
    if (!this.clipboard) return;
    const clone = cloneObjectSubtree(this.clipboard.object, true);
    const parent = this.clipboard.parent && this.isInAsset(this.clipboard.parent) ? this.clipboard.parent : this.studio.root;
    clone.name = this.uniqueObjectName(clone.name || clone.type || 'Object');
    clone.position.x += 0.35;
    clone.position.z += 0.35;
    parent.add(clone);
    this.studio.notifyChange();
    this.selectObject(clone);
    this.pushHistory();
    this.setStatus(UI.messages.pasted(clone.name), 'info');
  }

  private deleteSelection(): void {
    const target = this.selected;
    if (!target) return;
    const parent = target.parent;
    if (!parent || !this.isInAsset(parent)) return;
    const name = target.name || target.type;
    parent.remove(target);
    this.studio.notifyChange();
    this.pushHistory();
    this.setStatus(UI.messages.deleted(name), 'info');
  }

  private isInAsset(object: THREE.Object3D): boolean {
    let current: THREE.Object3D | null = object;
    while (current) {
      if (current === this.studio.root) return true;
      current = current.parent;
    }
    return false;
  }

  private selectObject(object: THREE.Object3D | null, options: { frame?: boolean } = {}): void {
    const target = object && this.isInAsset(object) ? object : null;
    this.selected = target;
    this.viewport.setSelected(target);
    this.hierarchy.setSelected(target);
    this.inspector.setObject(target);
    if (target) {
      const name = target.name || target.type;
      this.selectionChip.textContent = name;
      this.selectionChip.title = UI.messages.selectionChipTitle(name);
      this.selectionChip.hidden = false;
      this.statusSelection.textContent = UI.messages.selectionStatus(name);
      if (options.frame) this.viewport.frameObject(target);
    } else {
      this.selectionChip.hidden = true;
      this.selectionChip.textContent = '';
      this.selectionChip.removeAttribute('title');
      this.statusSelection.textContent = '';
    }
  }

  private handleUserSelect(object: THREE.Object3D | null, frame = false): void {
    this.selectObject(object, { frame });
    if (!object) {
      this.setStatus(UI.messages.selectionCleared, 'info');
      return;
    }
    const name = object.name || object.type;
    if (frame) {
      this.setStatus(UI.messages.framed(name), 'info');
    } else {
      const skinned = Boolean((object as THREE.SkinnedMesh).isSkinnedMesh);
      const kind = skinned
        ? UI.messages.kinds.skinned
        : (object as THREE.Mesh).isMesh
          ? UI.messages.kinds.mesh
          : (object as THREE.Bone).isBone
            ? UI.messages.kinds.bone
            : object.type;
      this.setStatus(UI.messages.selected(name, kind), 'info');
    }
  }

  private frameSelection(): void {
    if (this.selected) {
      this.viewport.frameObject(this.selected);
      this.setStatus(UI.messages.framed(this.selected.name || 'selection'), 'info');
    } else {
      this.viewport.frameAll();
      this.setStatus(UI.messages.framedScene, 'info');
    }
  }

  private setMode(mode: TransformMode): void {
    this.viewport.setMode(mode);
    this.topbar.setMode(mode);
    this.ensureGizmoSelection();
    this.setStatus(UI.messages.modeActive(UI.app.modeLabels[mode]), 'info');
  }

  /** Ensures a transform tool has something selected so its gizmo is visible. */
  private ensureGizmoSelection(): void {
    if (this.selected && this.isInAsset(this.selected)) return;
    if (this.studio.describe().stats.objects === 0) return;
    const candidate = this.studio.root.children[0] ?? this.studio.root;
    this.selectObject(candidate);
  }

  private setView(view: CameraView, announce = true): void {
    this.currentView = view;
    this.viewChipLabel.textContent = UI.app.viewLabels[view];
    this.viewport.setView(view);
    this.topbar.setView(view);
    if (announce) this.setStatus(UI.messages.viewChanged(UI.app.viewLabels[view]), 'info');
  }

  private setTheme(mode: ThemeMode): void {
    this.theme.setMode(mode);
    this.settings.setTheme(this.theme.getMode());
  }

  private setGridVisible(enabled: boolean): void {
    this.viewport.setGridVisible(enabled);
    this.settings.setState({ ...this.settings.getState(), gridVisible: enabled });
    this.setStatus(UI.messages.grid(enabled), 'info');
  }

  private setAxesVisible(enabled: boolean): void {
    this.viewport.setAxesVisible(enabled);
    this.settings.setState({ ...this.settings.getState(), axesVisible: enabled });
    this.setStatus(UI.messages.axes(enabled), 'info');
  }

  private setWireframe(enabled: boolean): void {
    this.viewport.setWireframe(enabled);
    this.settings.setState({ ...this.settings.getState(), wireframe: enabled });
    this.setStatus(UI.messages.wireframe(enabled), 'info');
  }

  private setSkeleton(enabled: boolean): void {
    this.viewport.setShowSkeleton(enabled);
    this.settings.setState({ ...this.settings.getState(), skeleton: enabled });
    this.setStatus(UI.messages.skeleton(enabled), 'info');
  }

  private setFov(value: number): void {
    this.viewport.setFov(value);
    this.settings.setState({ ...this.settings.getState(), fov: Math.round(this.viewport.getFov()) });
    this.setStatus(UI.messages.fov(Math.round(this.viewport.getFov())), 'info');
  }

  private setShadowQuality(quality: ShadowQuality): void {
    this.viewport.setShadowQuality(quality);
    this.settings.setState({ ...this.settings.getState(), shadowQuality: quality });
    this.setStatus(UI.messages.shadowQuality(UI.settings.camera.shadow[quality]), 'info');
  }

  private setExportFormat(format: ExportFormat): void {
    this.exportFormat = format;
    this.settings.setState({ ...this.settings.getState(), exportFormat: format });
    this.setStatus(UI.messages.exportPreset(UI.settings.export[format]), 'info');
  }

  private async handleExport(format: ExportFormat): Promise<void> {
    if (this.exportBusy) return;
    this.exportBusy = format;
    this.settings.setBusy(format);
    this.setStatus(UI.messages.exporting(format), 'busy');
    try {
      const result = await this.exportCurrent(format, { download: true });
      const size = formatBytes(result.bytes);
      const clipNote = UI.messages.exportedClipNote(result.clipNames);
      this.setStatus(UI.messages.exported(result.filename, size, clipNote), 'ready');
      this.showToast(UI.messages.exportedToast(result.filename, size), 'success');
    } catch (error) {
      const message = errorMessage(error);
      this.setStatus(UI.messages.exportFailed(message), 'error');
      this.showToast(UI.messages.exportFailed(message), 'error');
    } finally {
      this.exportBusy = null;
      this.settings.setBusy(null);
    }
  }

  private downloadExport(result: SceneExport): void {
    const mime = MIME_TYPES[result.format];
    const blob =
      result.encoding === 'base64'
        ? new Blob([decodeBase64(result.data)], { type: mime })
        : new Blob([result.data], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = result.filename;
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private setStatus(message: string, tone: StatusTone = 'ready'): void {
    this.statusbar.dataset.tone = tone;
    this.statusText.textContent = message;
    this.statusbar.title = message;
  }

  private showToast(message: string, tone: 'info' | 'success' | 'error'): void {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.dataset.tone = tone;
    toast.textContent = message;
    this.toastStack.append(toast);
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 240);
    }, 3600);
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    const mod = event.metaKey || event.ctrlKey;
    const typing = target?.closest('input, textarea, select, [contenteditable="true"], .cm-editor');
    const key = event.key.toLowerCase();

    if (mod && event.key === 'Enter') {
      // CodeMirror's own keymap already fires when the editor has focus.
      if (typing) return;
      event.preventDefault();
      void this.runScript();
      return;
    }

    if (mod && !event.altKey && key === 'o') {
      event.preventDefault();
      this.openFilePicker();
      return;
    }

    if (this.settings.isOpen()) return;

    // Let CodeMirror and form fields handle their own native undo/redo/copy/paste.
    if (typing) return;

    if (mod && !event.altKey) {
      if (key === 'z') {
        const handled = event.shiftKey ? this.redo() : this.undo();
        if (handled) event.preventDefault();
        return;
      }
      if (key === 'y' && !event.shiftKey) {
        if (this.redo()) event.preventDefault();
        return;
      }
      if (key === 'c') {
        if (this.selected) {
          event.preventDefault();
          this.copySelection();
        }
        return;
      }
      if (key === 'v') {
        if (this.clipboard) {
          event.preventDefault();
          this.pasteClipboard();
        }
        return;
      }
      return;
    }

    if (event.altKey || mod) return;

    const activation = target?.closest('button, a');
    if (activation && (key === ' ' || key === 'enter')) return;

    switch (key) {
      case 'w':
        this.setMode('translate');
        break;
      case 'e':
        this.setMode('rotate');
        break;
      case 'r':
        this.setMode('scale');
        break;
      case 'f':
        event.preventDefault();
        this.frameSelection();
        break;
      case ' ':
        event.preventDefault();
        this.timeline.togglePlay();
        break;
      case 'delete':
      case 'backspace':
        if (this.selected) {
          event.preventDefault();
          this.deleteSelection();
        }
        break;
      default:
        return;
    }
  };
}
