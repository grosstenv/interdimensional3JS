import * as THREE from 'three';

export interface InspectorOptions {
  onEdited?: (object: THREE.Object3D) => void;
  onEditCommit?: (object: THREE.Object3D) => void;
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
  if ((object as THREE.SkinnedMesh).isSkinnedMesh) return 'Skinned Mesh';
  if ((object as THREE.Mesh).isMesh) return 'Mesh';
  if ((object as THREE.Bone).isBone) return 'Bone';
  if ((object as THREE.Light).isLight) return object.type.replace(/([a-z])([A-Z])/g, '$1 $2');
  if ((object as THREE.Group).isGroup) return 'Group';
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
  private syncTransform: (() => void) | null = null;

  constructor(container: HTMLElement, options: InspectorOptions = {}) {
    this.options = options;
    container.innerHTML = `
      <section class="inspector-panel">
        <header class="panel-head">
          <div class="panel-title-block">
            <span class="panel-eyebrow">Properties</span>
            <h2 class="panel-title">Inspector</h2>
          </div>
        </header>
        <div class="inspector-body"></div>
      </section>`;
    this.body = container.querySelector('.inspector-body') as HTMLElement;
    this.setObject(null);
  }

  setObject(object: THREE.Object3D | null): void {
    this.syncTransform = null;
    this.body.replaceChildren();
    if (!object) {
      const empty = h('div', 'inspector-empty');
      empty.innerHTML = '<div class="empty-glyph">◎</div><p>Nothing selected</p><span>Pick an object in the viewport or hierarchy to edit its transform and PBR properties.</span>';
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
    const name = h('div', 'object-name', object.name || '(unnamed)');
    name.title = object.name;
    const meta = h('div', 'object-meta');
    const type = h('span', 'type-badge', typeLabel(object));
    meta.append(type);
    const stats: string[] = [];
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      const position = mesh.geometry.getAttribute('position');
      const triangles = mesh.geometry.index ? mesh.geometry.index.count / 3 : (position?.count ?? 0) / 3;
      stats.push(`${Math.round(triangles).toLocaleString('en-US')} tris`);
      if ((object as THREE.SkinnedMesh).isSkinnedMesh) {
        stats.push(`${(object as THREE.SkinnedMesh).skeleton.bones.length} bones`);
      }
    } else if ((object as THREE.Bone).isBone) {
      stats.push(object.parent ? `child of ${object.parent.name}` : 'skeleton root');
    } else if ((object as THREE.Group).isGroup) {
      stats.push(`${object.children.length} children`);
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
          'Skinned mesh — its transform is driven by the skeleton. Select a bone in the Hierarchy to pose it, or switch clips in the Timeline.',
        ),
      );
    } else if ((object as THREE.Bone).isBone) {
      this.body.append(
        h('div', 'object-note object-note--subtle', 'Bone transforms are local to the parent joint. An active clip overrides them while playing.'),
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
    const section = this.addSection('Transform', (object as THREE.Bone).isBone ? 'local' : 'world');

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

    addRow('Position', 'position', 0.05);
    addRow('Rotation', 'rotation', 1);
    addRow('Scale', 'scale', 0.01);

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
    const section = this.addSection('Material');
    const fields = h('div', 'material-fields');
    section.append(fields);

    if (materials.length > 1) {
      const row = h('div', 'prop-row');
      row.append(h('span', 'prop-label', 'Slot'));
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
        fields.append(h('p', 'prop-empty', 'This material type has no editable PBR controls.'));
        return;
      }

      const commit = (): void => {
        this.options.onEditCommit?.(mesh);
      };
      fields.append(
        this.colorRow(
          'Base Color',
          standard.color,
          () => {
            material.needsUpdate = true;
          },
          commit,
        ),
      );
      fields.append(
        this.rangeRow(
          'Metalness',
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
          'Roughness',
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
            'Emission',
            standard.emissive,
            () => {
              material.needsUpdate = true;
            },
            commit,
          ),
        );
        fields.append(
          this.rangeRow(
            'Glow',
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
            'Opacity',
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
    const section = this.addSection('Light');
    const commit = (): void => {
      this.options.onEditCommit?.(light);
    };
    section.append(
      this.colorRow(
        'Color',
        light.color,
        () => {
          /* color is applied live */
        },
        commit,
      ),
    );
    section.append(
      this.rangeRow(
        'Intensity',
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
