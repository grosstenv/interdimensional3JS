import { TEMPLATES, TEMPLATE_CATEGORIES, findTemplateByFilename } from './templates';
import { UI, modShortcut } from './strings';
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
  onUndo: () => void;
  onRedo: () => void;
  onOpen: () => void;
  onSettings: () => void;
  onReset: () => void;
  onTemplate: (id: string) => void;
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
  open: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.2 4.4c0-.6.5-1.1 1.1-1.1h2.9l1.3 1.5h5.2c.6 0 1.1.5 1.1 1.1v5.7c0 .6-.5 1.1-1.1 1.1H3.3c-.6 0-1.1-.5-1.1-1.1V4.4Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M2.6 6.4h10.8" fill="none" stroke="currentColor" stroke-width="1.15"/></svg>',
  settings: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="8" r="4.7" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.3 1.55"/></svg>',
  reset: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.8 2.8v3.8h3.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.3 6.3A5.3 5.3 0 1 1 8 13.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  undo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.6 3.6 2.4 6.8l3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.8 6.8h6.1a4.1 4.1 0 0 1 0 8.2H6.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  redo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10.4 3.6 3.2 3.2-3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.2 6.8H7.1a4.1 4.1 0 0 0 0 8.2h2.7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
} as const;

function integer(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

/** Application header: brand, scene context, stats, history, transform/camera tools, open/settings. */
export class Topbar {
  private readonly stats: Record<keyof TopbarStats, HTMLElement>;
  private readonly modeButtons: HTMLButtonElement[];
  private readonly viewButtons: HTMLButtonElement[];
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly sourceEl: HTMLElement;
  private readonly templateSelect: HTMLSelectElement;

  constructor(container: HTMLElement, handlers: TopbarHandlers) {
    container.innerHTML = `
      <header class="topbar">
        <div class="brand" title="${UI.topbar.brandTitle}">
          <span class="brand-mark">${ICON.cube}</span>
          <div class="brand-text">
            <span class="brand-name">${UI.topbar.brandName}<span class="brand-js">${UI.topbar.brandJs}</span></span>
            <span class="brand-sub">${UI.topbar.brandSub}</span>
          </div>
        </div>
        <a class="overview-link" href="./index.html" title="${UI.topbar.overview.title}">← ${UI.topbar.overview.label}</a>
        <span class="topbar-divider" aria-hidden="true"></span>
        <div class="scene-chip" title="${UI.topbar.sourceTitle}">${ICON.code}<span class="scene-source">${UI.topbar.sourceFallback}.ts</span></div>
        <label class="template-picker" title="${UI.topbar.template.title}">
          <span class="template-picker-label">${UI.topbar.template.label}</span>
          <select class="template-select" aria-label="${UI.topbar.template.aria}">
            <option value="">${UI.topbar.template.placeholder}</option>
          </select>
        </label>
        <div class="topbar-stats" aria-label="${UI.topbar.stats.aria}">
          <div class="topbar-stat"><b data-stat="objects">0</b><span>${UI.topbar.stats.objects}</span></div>
          <div class="topbar-stat"><b data-stat="triangles">0</b><span>${UI.topbar.stats.triangles}</span></div>
          <div class="topbar-stat"><b data-stat="bones">0</b><span>${UI.topbar.stats.bones}</span></div>
          <div class="topbar-stat"><b data-stat="clips">0</b><span>${UI.topbar.stats.clips}</span></div>
        </div>
        <div class="toolbar">
          <div class="segmented history-group" role="group" aria-label="${UI.topbar.historyGroup}">
            <button class="tool-btn history-btn" type="button" data-history="undo" title="${UI.topbar.undo.title(modShortcut('Z'))}" aria-label="${UI.topbar.undo.label}" disabled>${ICON.undo}</button>
            <button class="tool-btn history-btn" type="button" data-history="redo" title="${UI.topbar.redo.title(modShortcut('Y'))}" aria-label="${UI.topbar.redo.label}" disabled>${ICON.redo}</button>
          </div>
          <div class="segmented" role="group" aria-label="${UI.topbar.transformGroup}">
            <button class="tool-btn" type="button" data-mode="translate" title="${UI.topbar.tools.translate.title}" aria-pressed="false">${ICON.move}<span class="tool-text">${UI.topbar.tools.translate.label}</span></button>
            <button class="tool-btn" type="button" data-mode="rotate" title="${UI.topbar.tools.rotate.title}" aria-pressed="false">${ICON.rotate}<span class="tool-text">${UI.topbar.tools.rotate.label}</span></button>
            <button class="tool-btn" type="button" data-mode="scale" title="${UI.topbar.tools.scale.title}" aria-pressed="false">${ICON.scale}<span class="tool-text">${UI.topbar.tools.scale.label}</span></button>
          </div>
          <div class="segmented" role="group" aria-label="${UI.topbar.viewsGroup}">
            <button class="tool-btn" type="button" data-view="perspective" title="${UI.topbar.views.perspective.title}" aria-pressed="false">${ICON.perspective}<span class="tool-text">${UI.topbar.views.perspective.label}</span></button>
            <button class="tool-btn" type="button" data-view="front" title="${UI.topbar.views.front.title}" aria-pressed="false">${ICON.front}<span class="tool-text">${UI.topbar.views.front.label}</span></button>
            <button class="tool-btn" type="button" data-view="side" title="${UI.topbar.views.side.title}" aria-pressed="false">${ICON.side}<span class="tool-text">${UI.topbar.views.side.label}</span></button>
            <button class="tool-btn" type="button" data-view="top" title="${UI.topbar.views.top.title}" aria-pressed="false">${ICON.top}<span class="tool-text">${UI.topbar.views.top.label}</span></button>
          </div>
          <div class="topbar-actions">
            <button class="open-button" type="button" data-action="open" title="${UI.topbar.open.title(modShortcut('O'))}" aria-label="${UI.topbar.open.aria}">${ICON.open}<span>${UI.topbar.open.label}</span></button>
            <button class="icon-button settings-button" type="button" data-action="settings" title="${UI.topbar.settings.title}" aria-label="${UI.topbar.settings.aria}">${ICON.settings}</button>
            <button class="icon-button reset-button" type="button" title="${UI.topbar.reset.title}" aria-label="${UI.topbar.reset.aria}">${ICON.reset}</button>
          </div>
        </div>
      </header>`;

    this.sourceEl = container.querySelector('.scene-source') as HTMLElement;
    this.templateSelect = container.querySelector('.template-select') as HTMLSelectElement;
    this.populateTemplates();
    this.stats = {
      objects: container.querySelector('[data-stat="objects"]') as HTMLElement,
      triangles: container.querySelector('[data-stat="triangles"]') as HTMLElement,
      bones: container.querySelector('[data-stat="bones"]') as HTMLElement,
      clips: container.querySelector('[data-stat="clips"]') as HTMLElement,
    };
    this.modeButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-mode]'));
    this.viewButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-view]'));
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
    (container.querySelector('.open-button') as HTMLButtonElement).addEventListener('click', () => {
      handlers.onOpen();
    });
    (container.querySelector('.settings-button') as HTMLButtonElement).addEventListener('click', () => {
      handlers.onSettings();
    });
    (container.querySelector('.reset-button') as HTMLButtonElement).addEventListener('click', () => {
      handlers.onReset();
    });
    this.undoButton.addEventListener('click', () => {
      if (!this.undoButton.disabled) handlers.onUndo();
    });
    this.redoButton.addEventListener('click', () => {
      if (!this.redoButton.disabled) handlers.onRedo();
    });
    this.templateSelect.addEventListener('change', () => {
      if (this.templateSelect.value) handlers.onTemplate(this.templateSelect.value);
    });
  }

  private populateTemplates(): void {
    for (const category of TEMPLATE_CATEGORIES) {
      const items = TEMPLATES.filter((template) => template.category === category);
      if (items.length === 0) continue;
      const group = document.createElement('optgroup');
      group.label = category;
      for (const template of items) {
        const option = document.createElement('option');
        option.value = template.id;
        option.textContent = template.label;
        option.title = template.description;
        group.append(option);
      }
      this.templateSelect.append(group);
    }
  }

  setSource(name: string): void {
    const display = name || UI.topbar.sourceFallback;
    this.sourceEl.textContent = display;
    this.sourceEl.title = display;
    const template = findTemplateByFilename(name);
    this.setTemplate(template?.id ?? '');
  }

  setTemplate(id: string): void {
    this.templateSelect.value = id;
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

  setHistory(canUndo: boolean, canRedo: boolean): void {
    this.undoButton.disabled = !canUndo;
    this.redoButton.disabled = !canRedo;
    this.undoButton.setAttribute('aria-disabled', String(!canUndo));
    this.redoButton.setAttribute('aria-disabled', String(!canRedo));
  }
}
