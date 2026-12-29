import type { ExportFormat } from '../engine';
import { UI } from './strings';
import type { ThemeMode } from './theme';

export type ShadowQuality = 'low' | 'medium' | 'high';

export interface SettingsState {
  theme: ThemeMode;
  gridVisible: boolean;
  axesVisible: boolean;
  wireframe: boolean;
  skeleton: boolean;
  fov: number;
  shadowQuality: ShadowQuality;
  exportFormat: ExportFormat;
}

export interface SettingsHandlers {
  onTheme: (mode: ThemeMode) => void;
  onGridVisible: (enabled: boolean) => void;
  onAxesVisible: (enabled: boolean) => void;
  onWireframe: (enabled: boolean) => void;
  onSkeleton: (enabled: boolean) => void;
  onFov: (value: number) => void;
  onShadowQuality: (quality: ShadowQuality) => void;
  onExport: (format: ExportFormat) => void;
  onExportFormat: (format: ExportFormat) => void;
}

const FORMATS: ExportFormat[] = ['glb', 'obj', 'ts'];


const CLOSE_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m3.5 3.5 9 9m0-9-9 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

/** Gear popover containing theme, viewport helpers, camera/shadow, and export presets. */
export class SettingsPanel {
  private readonly root: HTMLElement;
  private readonly handlers: SettingsHandlers;
  private readonly themeButtons: HTMLButtonElement[];
  private readonly gridToggle: HTMLInputElement;
  private readonly axesToggle: HTMLInputElement;
  private readonly wireframeToggle: HTMLInputElement;
  private readonly skeletonToggle: HTMLInputElement;
  private readonly fovInput: HTMLInputElement;
  private readonly fovOutput: HTMLOutputElement;
  private readonly shadowSelect: HTMLSelectElement;
  private readonly presetButtons: HTMLButtonElement[];
  private readonly exportButton: HTMLButtonElement;
  private readonly exportHint: HTMLElement;
  private previousFocus: HTMLElement | null = null;
  private canExport = false;
  private busy: ExportFormat | null = null;
  private state: SettingsState;

  constructor(host: HTMLElement, initialState: SettingsState, handlers: SettingsHandlers) {
    this.handlers = handlers;
    this.state = { ...initialState };
    host.innerHTML = `
      <div class="settings-backdrop" data-settings-close hidden></div>
      <section class="settings-popover" role="dialog" aria-modal="true" aria-labelledby="settings-title" hidden>
        <header class="settings-head">
          <div class="settings-heading">
            <span class="panel-eyebrow">${UI.settings.subtitle}</span>
            <h2 class="settings-title" id="settings-title">${UI.settings.title}</h2>
          </div>
          <button class="icon-button settings-close" type="button" title="${UI.settings.close.title}" aria-label="${UI.settings.close.label}">${CLOSE_ICON}</button>
        </header>
        <div class="settings-body">
          <section class="settings-section">
            <h3 class="settings-label">${UI.settings.sections.appearance}</h3>
            <div class="settings-row">
              <div class="settings-copy">
                <span class="settings-row-label">${UI.settings.theme.label}</span>
                <span class="settings-row-hint">${UI.settings.theme.hint}</span>
              </div>
              <div class="segmented settings-segmented" role="group" aria-label="${UI.settings.theme.label}">
                <button class="tool-btn settings-choice" type="button" data-theme-choice="auto" aria-pressed="false">${UI.settings.theme.auto}</button>
                <button class="tool-btn settings-choice" type="button" data-theme-choice="dark" aria-pressed="false">${UI.settings.theme.dark}</button>
                <button class="tool-btn settings-choice" type="button" data-theme-choice="light" aria-pressed="false">${UI.settings.theme.light}</button>
              </div>
            </div>
          </section>

          <section class="settings-section">
            <h3 class="settings-label">${UI.settings.sections.viewport}</h3>
            <label class="settings-row settings-toggle-row">
              <span class="settings-copy">
                <span class="settings-row-label">${UI.settings.toggles.grid.label}</span>
                <span class="settings-row-hint">${UI.settings.toggles.grid.hint}</span>
              </span>
              <span class="toggle-field">
                <input class="settings-toggle" data-setting="grid" type="checkbox" />
                <span class="toggle-ui"></span>
              </span>
            </label>
            <label class="settings-row settings-toggle-row">
              <span class="settings-copy">
                <span class="settings-row-label">${UI.settings.toggles.axes.label}</span>
                <span class="settings-row-hint">${UI.settings.toggles.axes.hint}</span>
              </span>
              <span class="toggle-field">
                <input class="settings-toggle" data-setting="axes" type="checkbox" />
                <span class="toggle-ui"></span>
              </span>
            </label>
            <label class="settings-row settings-toggle-row">
              <span class="settings-copy">
                <span class="settings-row-label">${UI.settings.toggles.wireframe.label}</span>
                <span class="settings-row-hint">${UI.settings.toggles.wireframe.hint}</span>
              </span>
              <span class="toggle-field">
                <input class="settings-toggle" data-setting="wireframe" type="checkbox" />
                <span class="toggle-ui"></span>
              </span>
            </label>
            <label class="settings-row settings-toggle-row">
              <span class="settings-copy">
                <span class="settings-row-label">${UI.settings.toggles.skeleton.label}</span>
                <span class="settings-row-hint">${UI.settings.toggles.skeleton.hint}</span>
              </span>
              <span class="toggle-field">
                <input class="settings-toggle" data-setting="skeleton" type="checkbox" />
                <span class="toggle-ui"></span>
              </span>
            </label>
          </section>

          <section class="settings-section">
            <h3 class="settings-label">${UI.settings.sections.camera}</h3>
            <div class="settings-row settings-row--stacked">
              <div class="settings-copy settings-copy--inline">
                <span class="settings-row-label">${UI.settings.camera.fov.label}</span>
                <output class="settings-output" data-settings-fov-output>38°</output>
              </div>
              <span class="settings-row-hint">${UI.settings.camera.fov.hint}</span>
              <input class="range-input settings-range" data-settings="fov" type="range" min="20" max="80" step="1" value="38" aria-label="${UI.settings.camera.fov.label}" />
            </div>
            <label class="settings-row settings-toggle-row">
              <span class="settings-copy">
                <span class="settings-row-label">${UI.settings.camera.shadow.label}</span>
                <span class="settings-row-hint">${UI.settings.camera.shadow.hint}</span>
              </span>
              <select class="select-input settings-select" data-settings="shadow" aria-label="${UI.settings.camera.shadow.label}">
                <option value="low">${UI.settings.camera.shadow.low}</option>
                <option value="medium">${UI.settings.camera.shadow.medium}</option>
                <option value="high">${UI.settings.camera.shadow.high}</option>
              </select>
            </label>
          </section>

          <section class="settings-section">
            <h3 class="settings-label">${UI.settings.sections.export}</h3>
            <div class="settings-row">
              <div class="settings-copy">
                <span class="settings-row-label">${UI.settings.export.label}</span>
                <span class="settings-row-hint">${UI.settings.export.hint}</span>
              </div>
              <div class="segmented settings-segmented" role="group" aria-label="${UI.settings.export.label}">
                ${FORMATS.map(
                  (format) =>
                    `<button class="tool-btn settings-choice" type="button" data-export-preset="${format}" aria-pressed="false">${UI.settings.export[format]}</button>`,
                ).join('')}
              </div>
            </div>
            <div class="settings-export-row">
              <span class="settings-row-hint" data-settings-export-hint>${UI.settings.export.hint}</span>
              <button class="settings-export-button" type="button" data-settings-export disabled>
                <span data-settings-export-label>${UI.settings.export.action(UI.settings.export.glb)}</span>
              </button>
            </div>
          </section>
        </div>
      </section>`;

    this.root = host.querySelector('.settings-popover') as HTMLElement;
    this.themeButtons = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-theme-choice]'));
    this.gridToggle = host.querySelector('[data-setting="grid"]') as HTMLInputElement;
    this.axesToggle = host.querySelector('[data-setting="axes"]') as HTMLInputElement;
    this.wireframeToggle = host.querySelector('[data-setting="wireframe"]') as HTMLInputElement;
    this.skeletonToggle = host.querySelector('[data-setting="skeleton"]') as HTMLInputElement;
    this.fovInput = host.querySelector('[data-settings="fov"]') as HTMLInputElement;
    this.fovOutput = host.querySelector('[data-settings-fov-output]') as HTMLOutputElement;
    this.shadowSelect = host.querySelector('[data-settings="shadow"]') as HTMLSelectElement;
    this.presetButtons = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-export-preset]'));
    this.exportButton = host.querySelector('[data-settings-export]') as HTMLButtonElement;
    this.exportHint = host.querySelector('[data-settings-export-hint]') as HTMLElement;
    const backdrop = host.querySelector('[data-settings-close]') as HTMLElement;
    const closeButton = host.querySelector('.settings-close') as HTMLButtonElement;

    backdrop.addEventListener('click', () => this.close());
    closeButton.addEventListener('click', () => this.close());
    for (const button of this.themeButtons) {
      button.addEventListener('click', () => {
        const mode = button.dataset.themeChoice as ThemeMode;
        this.handlers.onTheme(mode);
      });
    }
    this.gridToggle.addEventListener('change', () => this.handlers.onGridVisible(this.gridToggle.checked));
    this.axesToggle.addEventListener('change', () => this.handlers.onAxesVisible(this.axesToggle.checked));
    this.wireframeToggle.addEventListener('change', () => this.handlers.onWireframe(this.wireframeToggle.checked));
    this.skeletonToggle.addEventListener('change', () => this.handlers.onSkeleton(this.skeletonToggle.checked));
    this.fovInput.addEventListener('input', () => {
      const value = Number(this.fovInput.value);
      this.fovOutput.textContent = `${value}°`;
      this.syncRange();
      this.handlers.onFov(value);
    });
    this.shadowSelect.addEventListener('change', () => {
      this.handlers.onShadowQuality(this.shadowSelect.value as ShadowQuality);
    });
    for (const button of this.presetButtons) {
      button.addEventListener('click', () => {
        this.handlers.onExportFormat(button.dataset.exportPreset as ExportFormat);
      });
    }
    this.exportButton.addEventListener('click', () => {
      if (!this.exportButton.disabled) this.handlers.onExport(this.state.exportFormat);
    });
    document.addEventListener('keydown', this.handleKeyDown);
    this.setState(this.state);
  }

  getState(): SettingsState {
    return { ...this.state };
  }

  isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    if (this.isOpen()) return;
    this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = this.root.previousElementSibling as HTMLElement | null;
    if (backdrop) backdrop.hidden = false;
    this.root.hidden = false;
    const first = this.themeButtons.find((button) => button.getAttribute('aria-pressed') === 'true') ?? this.themeButtons[0];
    first?.focus();
  }

  close(): void {
    if (!this.isOpen()) return;
    const backdrop = this.root.previousElementSibling as HTMLElement | null;
    if (backdrop) backdrop.hidden = true;
    this.root.hidden = true;
    this.previousFocus?.focus();
    this.previousFocus = null;
  }

  toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  setState(next: SettingsState): void {
    this.state = { ...next };
    for (const button of this.themeButtons) {
      const active = button.dataset.themeChoice === this.state.theme;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    this.gridToggle.checked = this.state.gridVisible;
    this.axesToggle.checked = this.state.axesVisible;
    this.wireframeToggle.checked = this.state.wireframe;
    this.skeletonToggle.checked = this.state.skeleton;
    this.fovInput.value = String(this.state.fov);
    this.fovOutput.textContent = `${this.state.fov}°`;
    this.syncRange();
    this.shadowSelect.value = this.state.shadowQuality;
    for (const button of this.presetButtons) {
      const active = button.dataset.exportPreset === this.state.exportFormat;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    this.syncExport();
  }

  setTheme(mode: ThemeMode): void {
    this.setState({ ...this.state, theme: mode });
  }

  setCanExport(canExport: boolean): void {
    this.canExport = canExport;
    this.syncExport();
  }

  setBusy(format: ExportFormat | null): void {
    this.busy = format;
    this.syncExport();
  }

  destroy(): void {
    document.removeEventListener('keydown', this.handleKeyDown);
  }

  private syncRange(): void {
    const min = Number(this.fovInput.min) || 20;
    const max = Number(this.fovInput.max) || 80;
    const value = Number(this.fovInput.value);
    const ratio = max > min ? (value - min) / (max - min) : 0;
    this.fovInput.style.setProperty('--progress', `${Math.max(0, Math.min(100, ratio * 100))}%`);
  }

  private syncExport(): void {
    this.exportButton.disabled = !this.canExport || this.busy !== null;
    const active = this.busy ?? this.state.exportFormat;
    const label = this.busy ? UI.settings.export.busy : UI.settings.export.action(UI.settings.export[active]);
    const labelEl = this.exportButton.querySelector('[data-settings-export-label]');
    if (labelEl) labelEl.textContent = label;
    this.exportButton.classList.toggle('is-busy', this.busy !== null);
    this.exportHint.textContent = this.canExport ? UI.settings.export.hint : UI.messages.exportEmpty;
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.isOpen()) {
      event.preventDefault();
      this.close();
    }
  };
}
