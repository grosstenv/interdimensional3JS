import * as THREE from 'three';
import { UI } from './strings';

export interface HierarchyPanelOptions {
  onSelect: (object: THREE.Object3D | null) => void;
  onFrame: (object: THREE.Object3D | null) => void;
}

const ICONS: Record<string, string> = {
  mesh: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.7 13.8 5v6L8 14.3 2.2 11V5L8 1.7Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M2.4 5.1 8 8.4l5.6-3.3M8 8.4v5.7" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>',
  skinned: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.7 13.8 5v6L8 14.3 2.2 11V5L8 1.7Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/><path d="M8 8 5 11.8M8 8l3-4.2" stroke="currentColor" stroke-width="1.1"/></svg>',
  bone: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4" cy="11.8" r="2" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="12" cy="4.2" r="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="m5.4 10.5 5.2-4.9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  group: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 4.2c0-.6.5-1.1 1.1-1.1h3l1.4 1.5h5.8c.6 0 1.1.5 1.1 1.1v6c0 .6-.5 1.1-1.1 1.1H2.9c-.6 0-1.1-.5-1.1-1.1V4.2Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  light: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.4v1.7M8 12.9v1.7M1.4 8h1.7M12.9 8h1.7M3.3 3.3l1.2 1.2M11.5 11.5l1.2 1.2M12.7 3.3l-1.2 1.2M4.5 11.5l-1.2 1.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
};

function iconFor(object: THREE.Object3D): { kind: string; label: string } {
  if ((object as THREE.SkinnedMesh).isSkinnedMesh) return { kind: 'skinned', label: UI.hierarchy.kind.skinned };
  if ((object as THREE.Mesh).isMesh) return { kind: 'mesh', label: UI.hierarchy.kind.mesh };
  if ((object as THREE.Bone).isBone) return { kind: 'bone', label: UI.hierarchy.kind.bone };
  if ((object as THREE.Light).isLight) {
    return { kind: 'light', label: object.type.replace('Light', '') + UI.hierarchy.kinds.lightSuffix };
  }
  if ((object as THREE.Group).isGroup) return { kind: 'group', label: UI.hierarchy.kinds.group };
  return { kind: 'group', label: object.type };
}

/** Scene outliner: meshes, groups, lights, and every bone in a collapsible tree. */
export class HierarchyPanel {
  private readonly options: HierarchyPanelOptions;
  private readonly tree: HTMLElement;
  private readonly countLabel: HTMLElement;
  private readonly frameButton: HTMLButtonElement;
  private root: THREE.Object3D | null = null;
  private selected: THREE.Object3D | null = null;
  private collapsed = new Set<THREE.Object3D>();
  private objects = new Map<string, THREE.Object3D>();

  constructor(container: HTMLElement, options: HierarchyPanelOptions) {
    this.options = options;
    container.innerHTML = `
      <section class="hierarchy-panel">
        <header class="panel-head">
          <div class="panel-title-block">
            <span class="panel-eyebrow">${UI.hierarchy.eyebrow}</span>
            <h2 class="panel-title">${UI.hierarchy.title}</h2>
          </div>
          <button class="icon-button frame-button" type="button" title="${UI.hierarchy.frame.title}" aria-label="${UI.hierarchy.frame.aria}">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2 5.6V2h3.6M10.4 2H14v3.6M14 10.4V14h-3.6M5.6 14H2v-3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/></svg>
          </button>
        </header>
        <div class="hierarchy-tree" role="tree" tabindex="0"></div>
        <footer class="panel-foot">
          <span class="hierarchy-count"></span>
          <span class="panel-hint">${UI.hierarchy.hint}</span>
        </footer>
      </section>`;
    this.tree = container.querySelector('.hierarchy-tree') as HTMLElement;
    this.countLabel = container.querySelector('.hierarchy-count') as HTMLElement;
    this.frameButton = container.querySelector('.frame-button') as HTMLButtonElement;
    this.frameButton.addEventListener('click', () => this.options.onFrame(this.selected));
    this.tree.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const rows = Array.from(this.tree.querySelectorAll<HTMLElement>('.tree-row'));
        if (rows.length === 0) return;
        const current = rows.findIndex((row) => row.classList.contains('is-selected'));
        const next = event.key === 'ArrowDown' ? Math.min(rows.length - 1, current + 1) : Math.max(0, current <= 0 ? 0 : current - 1);
        const row = rows[next];
        const object = this.objectForRow(row);
        if (object) this.options.onSelect(object);
      }
    });
  }

  setRoot(root: THREE.Object3D | null): void {
    this.root = root;
    this.collapsed.clear();
    this.render();
  }

  setSelected(object: THREE.Object3D | null): void {
    this.selected = object;
    if (object) {
      let current = object.parent;
      let changed = false;
      while (current && current !== this.root) {
        if (this.collapsed.delete(current)) changed = true;
        current = current.parent;
      }
      if (changed) this.render();
    }
    for (const row of this.tree.querySelectorAll<HTMLElement>('.tree-row')) {
      const active = this.objectForRow(row) === object;
      row.classList.toggle('is-selected', active);
      row.setAttribute('aria-selected', String(active));
      if (active) row.scrollIntoView({ block: 'nearest' });
    }
  }

  private objectForRow(row: HTMLElement | undefined): THREE.Object3D | null {
    if (!row) return null;
    const id = row.dataset.objectId;
    return id ? this.objects.get(id) ?? null : null;
  }

  private render(): void {
    this.tree.replaceChildren();
    this.objects = new Map<string, THREE.Object3D>();
    const objects = this.objects;
    const children = this.root?.children ?? [];
    if (children.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tree-empty';
      empty.innerHTML = `<div class="tree-empty-icon">◌</div><p>${UI.hierarchy.empty.title}</p><span>${UI.hierarchy.empty.hint}</span>`;
      this.tree.append(empty);
      this.countLabel.textContent = UI.hierarchy.count(0, 0);
      return;
    }

    let id = 0;
    let total = 0;
    let bones = 0;
    const appendRows = (object: THREE.Object3D, depth: number): void => {
      total++;
      if ((object as THREE.Bone).isBone) bones++;
      const key = String(id++);
      objects.set(key, object);
      const info = iconFor(object);
      const hasChildren = object.children.length > 0;
      const isCollapsed = this.collapsed.has(object);

      const row = document.createElement('div');
      row.className = 'tree-row';
      row.dataset.objectId = key;
      row.dataset.depth = String(depth);
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-selected', String(object === this.selected));
      row.style.setProperty('--depth', String(depth));
      row.title = `${object.name || UI.hierarchy.kind.unnamed} · ${info.label}`;
      if (object === this.selected) row.classList.add('is-selected');

      const caret = document.createElement('span');
      caret.className = `tree-caret${hasChildren ? '' : ' is-leaf'}${isCollapsed ? ' is-collapsed' : ''}`;
      caret.innerHTML = hasChildren
        ? '<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="m3 1.5 4 3.5-4 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '';
      if (hasChildren) {
        caret.addEventListener('click', (event) => {
          event.stopPropagation();
          if (this.collapsed.has(object)) this.collapsed.delete(object);
          else this.collapsed.add(object);
          this.render();
        });
      }

      const icon = document.createElement('span');
      icon.className = `tree-icon tree-icon--${info.kind}`;
      icon.innerHTML = ICONS[info.kind] ?? ICONS.group;

      const label = document.createElement('span');
      label.className = 'tree-label';
      label.textContent = object.name || UI.hierarchy.kind.unnamed;

      row.append(caret, icon, label);
      row.addEventListener('click', () => this.options.onSelect(object));
      row.addEventListener('dblclick', () => this.options.onFrame(object));
      this.tree.append(row);

      if (hasChildren && !isCollapsed) {
        for (const child of object.children) appendRows(child, depth + 1);
      }
    };
    for (const child of children) appendRows(child, 0);
    this.countLabel.textContent = UI.hierarchy.count(total, bones);
  }
}
