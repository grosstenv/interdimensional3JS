import * as THREE from 'three';
import type { SelfCheckReport } from '../engine';
import { UI } from './strings';

export interface InspectorOptions {
  onEdited?: (object: THREE.Object3D) => void;
  onEditCommit?: (object: THREE.Object3D) => void;
  runSelfCheck?: () => SelfCheckReport;
}

type Tag = keyof HTMLElementTagNameMap;

function h<K extends Tag>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function format(value: number, precision: number, suffix = ''): string {
  const rounded = Number(value.toFixed(precision));
  return `${Object.is(rounded, -0) ? 0 : rounded}${suffix}`;
}

function typeLabel(object: THREE.Object3D): string {
  if ((object as THREE.SkinnedMesh).isSkinnedMesh) return UI.inspector.types.skinned;
  if ((object as THREE.Mesh).isMesh) return UI.inspector.types.mesh;
  if ((object as THREE.Bone).isBone) return UI.inspector.types.bone;
  if ((object as THREE.Light).isLight) return object.type.replace(/([a-z])([A-Z])/g, '$1 $2');
  if ((object as THREE.Group).isGroup) return UI.inspector.types.group;
  return object.type;
}

function glyph(object: THREE.Object3D): { text: string; kind: string } {
  if ((object as THREE.SkinnedMesh).isSkinnedMesh) return { text: 'S', kind: 'skinned' };
  if ((object as THREE.Mesh).isMesh) return { text: 'M', kind: 'mesh' };
  if ((object as THREE.Bone).isBone) return { text: 'B', kind: 'bone' };
  if ((object as THREE.Light).isLight) return { text: 'L', kind: 'light' };
  return { text: 'G', kind: 'group' };
}

/** Transform, PBR material, and light property inspector for the selected object. */
export class InspectorPanel {
  private readonly body: HTMLElement;
  private readonly options: InspectorOptions;
  private readonly selfCheckButton: HTMLButtonElement;
  private readonly selfCheckReport: HTMLElement;
  private syncTransform: (() => void) | null = null;
  private lastReport: SelfCheckReport | null = null;

  constructor(container: HTMLElement, options: InspectorOptions = {}) {
    this.options = options;
    container.innerHTML = `
      <section class="inspector-panel">
        <header class="panel-head">
          <div class="panel-title-block">
            <span class="panel-eyebrow">${UI.inspector.eyebrow}</span>
            <h2 class="panel-title">${UI.inspector.title}</h2>
          </div>
          <button class="self-check-button" type="button" title="${UI.inspector.selfCheck.title}" aria-label="${UI.inspector.selfCheck.title}">
            <span class="self-check-dot" aria-hidden="true"></span>
            <span class="self-check-label">${UI.inspector.selfCheck.label}</span>
            <span class="self-check-badge" data-tone="idle">${UI.inspector.selfCheck.idle}</span>
          </button>
        </header>
        <div class="self-check-report" hidden></div>
        <div class="inspector-body"></div>
      </section>`;
    this.body = container.querySelector('.inspector-body') as HTMLElement;
    this.selfCheckButton = container.querySelector('.self-check-button') as HTMLButtonElement;
    this.selfCheckReport = container.querySelector('.self-check-report') as HTMLElement;
    this.selfCheckButton.addEventListener('click', () => this.runSelfCheck());
    this.setObject(null);
  }

  /** Clears any displayed diagnostics, e.g. after rebuilding the scene. */
  resetSelfCheck(): void {
    this.lastReport = null;
    this.renderSelfCheckBadge();
    this.selfCheckReport.hidden = true;
    this.selfCheckReport.replaceChildren();
  }

  /** Runs the supplied self-check callback and renders the structured report. */
  runSelfCheck(): SelfCheckReport | null {
    const report = this.options.runSelfCheck?.() ?? null;
    this.setSelfCheckReport(report);
    return report;
  }

  /** Displays a precomputed self-check report. */
  setSelfCheckReport(report: SelfCheckReport | null): void {
    this.lastReport = report;
    this.renderSelfCheckBadge();
    this.selfCheckReport.replaceChildren();
    if (!report) {
      this.selfCheckReport.hidden = true;
      return;
    }
    this.selfCheckReport.hidden = false;
    const head = h('div', 'self-check-head');
    head.append(
      h(
        'span',
        `self-check-status ${report.ok ? 'is-pass' : 'is-fail'}`,
        report.ok ? `✓ ${UI.inspector.selfCheck.pass}` : `✕ ${UI.inspector.selfCheck.fail}`,
      ),
      h(
        'span',
        'self-check-summary',
        UI.inspector.selfCheck.summary(report.summary.errors, report.summary.warnings, report.summary.meshes),
      ),
    );
    const com = report.centerOfMass;
    const comLine = h(
      'div',
      'self-check-com',
      UI.inspector.selfCheck.com(format(com[0], 2), format(com[1], 2), format(com[2], 2)),
    );
    this.selfCheckReport.append(head, comLine);
    if (report.issues.length === 0) {
      this.selfCheckReport.append(h('p', 'self-check-empty', UI.inspector.selfCheck.noIssues));
      return;
    }
    const list = h('ul', 'self-check-list');
    for (const issue of report.issues) {
      const item = h('li', `self-check-item self-check-item--${issue.severity}`);
      item.append(h('span', 'self-check-code', issue.code), h('span', 'self-check-message', issue.message));
      item.title = issue.objects.join(', ');
      list.append(item);
    }
    this.selfCheckReport.append(list);
  }

  private renderSelfCheckBadge(): void {
    const badge = this.selfCheckButton.querySelector('.self-check-badge') as HTMLElement;
    const report = this.lastReport;
    badge.dataset.tone = report ? (report.ok ? (report.summary.warnings > 0 ? 'warn' : 'pass') : 'fail') : 'idle';
    badge.textContent = report
      ? report.ok
        ? `${UI.inspector.selfCheck.pass}${report.summary.warnings > 0 ? ` · ${report.summary.warnings}w` : ''}`
        : `${report.summary.errors}e · ${report.summary.warnings}w`
      : UI.inspector.selfCheck.idle;
    this.selfCheckButton.setAttribute('aria-pressed', String(Boolean(report)));
  }

  setObject(object: THREE.Object3D | null): void {
    this.syncTransform = null;
    this.body.replaceChildren();
    if (!object) {
      const empty = h('div', 'inspector-empty');
      empty.innerHTML = `<div class="empty-glyph">${UI.inspector.empty.glyph}</div><p>${UI.inspector.empty.title}</p><span>${UI.inspector.empty.hint}</span>`;
      this.body.append(empty);
      return;
    }

    this.buildSummary(object);
    const mesh = object as THREE.Mesh;
    // Skinned mesh transforms are view-only (geometry is baked in model space
    // and posed through bones), so surface material controls first instead.
    if (!(object as THREE.SkinnedMesh).isSkinnedMesh) this.buildTransform(object);
    if (mesh.isMesh && mesh.material) this.buildMaterial(mesh);
    if ((object as THREE.Light).isLight) this.buildLight(object as THREE.Light);
  }

  refreshTransform(): void {
    this.syncTransform?.();
  }

  private commitChange(input: HTMLInputElement, commit: () => void): void {
    const value = input.value;
    if (input.dataset.committedValue === value) return;
    input.dataset.committedValue = value;
    commit();
  }

  private buildSummary(object: THREE.Object3D): void {
    const info = glyph(object);
    const summary = h('div', 'object-summary');
    const badge = h('span', `object-glyph object-glyph--${info.kind}`, info.text);
    const text = h('div', 'object-summary-text');
    const name = h('div', 'object-name', object.name || UI.inspector.summary.unnamed);
    name.title = object.name;
    const meta = h('div', 'object-meta');
    const type = h('span', 'type-badge', typeLabel(object));
    meta.append(type);
    const stats: string[] = [];
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      const position = mesh.geometry.getAttribute('position');
      const triangles = mesh.geometry.index ? mesh.geometry.index.count / 3 : (position?.count ?? 0) / 3;
      stats.push(UI.inspector.summary.tris(Math.round(triangles)));
      if ((object as THREE.SkinnedMesh).isSkinnedMesh) {
        stats.push(UI.inspector.summary.bones((object as THREE.SkinnedMesh).skeleton.bones.length));
      }
    } else if ((object as THREE.Bone).isBone) {
      stats.push(object.parent ? UI.inspector.summary.childOf(object.parent.name) : UI.inspector.summary.skeletonRoot);
    } else if ((object as THREE.Group).isGroup) {
      stats.push(UI.inspector.summary.children(object.children.length));
    }
    if (stats.length > 0) meta.append(h('span', 'summary-stats', stats.join(' · ')));
    text.append(name, meta);
    summary.append(badge, text);
    this.body.append(summary);

    if ((object as THREE.SkinnedMesh).isSkinnedMesh) {
      this.body.append(
        h(
          'div',
          'object-note',
          UI.inspector.summary.skinnedNote,
        ),
      );
    } else if ((object as THREE.Bone).isBone) {
      this.body.append(
        h('div', 'object-note object-note--subtle', UI.inspector.summary.boneNote),
      );
    }
  }

  private addSection(title: string, meta?: string): HTMLElement {
    const section = h('section', 'prop-section');
    const head = h('div', 'prop-head');
    head.append(h('h3', 'prop-title', title));
    if (meta) head.append(h('span', 'prop-meta', meta));
    section.append(head);
    this.body.append(section);
    return section;
  }

  private buildTransform(object: THREE.Object3D): void {
    const section = this.addSection(
      UI.inspector.sections.transform,
      (object as THREE.Bone).isBone ? UI.inspector.sections.local : UI.inspector.sections.world,
    );

    const inputs: Record<'position' | 'rotation' | 'scale', HTMLInputElement[]> = {
      position: [],
      rotation: [],
      scale: [],
    };
    const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];

    const addRow = (label: string, kind: 'position' | 'rotation' | 'scale', step: number): void => {
      const row = h('div', 'prop-row vec-row');
      row.append(h('span', 'prop-label', label));
      const fields = h('div', 'vec-fields');
      for (const axis of axes) {
        const field = h('label', `vec-field axis-${axis}`);
        field.append(h('span', 'axis-tag', axis.toUpperCase()));
        const input = h('input', 'num-input');
        input.type = 'number';
        input.step = String(step);
        input.setAttribute('aria-label', `${label} ${axis.toUpperCase()}`);
        input.addEventListener('input', () => {
          const values = inputs[kind].map((item) => Number(item.value));
          if (values.some((value) => !Number.isFinite(value))) return;
          if (kind === 'position') object.position.set(values[0], values[1], values[2]);
          else if (kind === 'rotation') {
            object.rotation.set(
              THREE.MathUtils.degToRad(values[0]),
              THREE.MathUtils.degToRad(values[1]),
              THREE.MathUtils.degToRad(values[2]),
              object.rotation.order,
            );
          } else {
            const safe = values.map((value) => (Math.abs(value) < 1e-4 ? (value < 0 ? -1e-4 : 1e-4) : value));
            object.scale.set(safe[0], safe[1], safe[2]);
          }
          this.options.onEdited?.(object);
        });
        input.addEventListener('change', () => {
          this.commitChange(input, () => this.options.onEditCommit?.(object));
        });
        input.addEventListener('blur', () => this.syncTransform?.());
        inputs[kind].push(input);
        field.append(input);
        fields.append(field);
      }
      row.append(fields);
      section.append(row);
    };

    addRow(UI.inspector.labels.position, 'position', 0.05);
    addRow(UI.inspector.labels.rotation, 'rotation', 1);
    addRow(UI.inspector.labels.scale, 'scale', 0.01);

    const sync = (): void => {
      axes.forEach((axis, index) => {
        const positionInput = inputs.position[index];
        const rotationInput = inputs.rotation[index];
        const scaleInput = inputs.scale[index];
        positionInput.value = format(object.position[axis], 3);
        rotationInput.value = format(THREE.MathUtils.radToDeg(object.rotation[axis]), 1);
        scaleInput.value = format(object.scale[axis], 3);
        positionInput.dataset.committedValue = positionInput.value;
        rotationInput.dataset.committedValue = rotationInput.value;
        scaleInput.dataset.committedValue = scaleInput.value;
      });
    };
    sync();
    this.syncTransform = sync;
  }

  private colorRow(label: string, color: THREE.Color, onChange: () => void, onCommit?: () => void): HTMLElement {
    const row = h('div', 'prop-row color-row');
    row.append(h('span', 'prop-label', label));
    const control = h('div', 'color-control');
    const input = h('input', 'color-input');
    input.type = 'color';
    input.value = `#${color.getHexString()}`;
    input.setAttribute('aria-label', label);
    const code = h('code', 'color-hex', `#${color.getHexString().toUpperCase()}`);
    input.dataset.committedValue = input.value;
    input.addEventListener('input', () => {
      color.set(input.value);
      code.textContent = input.value.toUpperCase();
      onChange();
    });
    input.addEventListener('change', () => {
      this.commitChange(input, () => onCommit?.());
    });
    control.append(input, code);
    row.append(control);
    return row;
  }

  private rangeRow(
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onInput: (value: number) => void,
    onCommit?: () => void,
  ): HTMLElement {
    const row = h('div', 'prop-row slider-row');
    row.append(h('span', 'prop-label', label));
    const control = h('div', 'slider-control');
    const input = h('input', 'range-input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.setAttribute('aria-label', label);
    const output = h('output', 'range-value', Number(value.toFixed(2)).toString());
    const syncProgress = (current: number): void => {
      const ratio = max > min ? (current - min) / (max - min) : 0;
      input.style.setProperty('--progress', `${THREE.MathUtils.clamp(ratio * 100, 0, 100)}%`);
    };
    syncProgress(value);
    input.dataset.committedValue = input.value;
    input.addEventListener('input', () => {
      const next = Number(input.value);
      onInput(next);
      output.textContent = Number(next.toFixed(2)).toString();
      syncProgress(next);
    });
    input.addEventListener('change', () => {
      this.commitChange(input, () => onCommit?.());
    });
    control.append(input, output);
    row.append(control);
    return row;
  }

  private buildMaterial(mesh: THREE.Mesh): void {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.length === 0) return;
    let slot = 0;
    const section = this.addSection(UI.inspector.sections.material);
    const fields = h('div', 'material-fields');
    section.append(fields);

    if (materials.length > 1) {
      const row = h('div', 'prop-row');
      row.append(h('span', 'prop-label', UI.inspector.labels.slot));
      const select = h('select', 'select-input');
      materials.forEach((item, index) => {
        const option = h('option', undefined, `${index} · ${item.name || item.type}`);
        option.value = String(index);
        select.append(option);
      });
      select.addEventListener('change', () => {
        slot = Number(select.value);
        renderFields();
      });
      row.append(select);
      section.insertBefore(row, fields);
    }

    const renderFields = (): void => {
      fields.replaceChildren();
      const material = materials[Math.min(slot, materials.length - 1)];
      const standard = material as THREE.MeshStandardMaterial;
      const nameRow = h('div', 'material-name-row');
      nameRow.append(h('span', 'material-name', material.name || material.type));
      nameRow.append(h('span', 'type-badge type-badge--muted', material.type.replace('Material', '')));
      fields.append(nameRow);

      if (!('color' in material) || !('roughness' in material) || !('metalness' in material)) {
        fields.append(h('p', 'prop-empty', UI.inspector.material.noControls));
        return;
      }

      const commit = (): void => {
        this.options.onEditCommit?.(mesh);
      };
      fields.append(
        this.colorRow(
          UI.inspector.labels.baseColor,
          standard.color,
          () => {
            material.needsUpdate = true;
          },
          commit,
        ),
      );
      fields.append(
        this.rangeRow(
          UI.inspector.labels.metalness,
          standard.metalness,
          0,
          1,
          0.01,
          (value) => {
            standard.metalness = value;
          },
          commit,
        ),
      );
      fields.append(
        this.rangeRow(
          UI.inspector.labels.roughness,
          standard.roughness,
          0,
          1,
          0.01,
          (value) => {
            standard.roughness = value;
          },
          commit,
        ),
      );

      if (standard.emissive && (standard.emissive.getHex() !== 0 || standard.emissiveIntensity > 0)) {
        fields.append(
          this.colorRow(
            UI.inspector.labels.emission,
            standard.emissive,
            () => {
              material.needsUpdate = true;
            },
            commit,
          ),
        );
        fields.append(
          this.rangeRow(
            UI.inspector.labels.glow,
            standard.emissiveIntensity,
            0,
            5,
            0.05,
            (value) => {
              standard.emissiveIntensity = value;
            },
            commit,
          ),
        );
      }
      if (material.transparent || material.opacity < 1) {
        fields.append(
          this.rangeRow(
            UI.inspector.labels.opacity,
            material.opacity,
            0,
            1,
            0.01,
            (value) => {
              material.opacity = value;
            },
            commit,
          ),
        );
      }
    };
    renderFields();
  }

  private buildLight(light: THREE.Light): void {
    const section = this.addSection(UI.inspector.sections.light);
    const commit = (): void => {
      this.options.onEditCommit?.(light);
    };
    section.append(
      this.colorRow(
        UI.inspector.labels.color,
        light.color,
        () => {
          /* color is applied live */
        },
        commit,
      ),
    );
    section.append(
      this.rangeRow(
        UI.inspector.labels.intensity,
        light.intensity,
        0,
        10,
        0.1,
        (value) => {
          light.intensity = value;
        },
        commit,
      ),
    );
  }
}
