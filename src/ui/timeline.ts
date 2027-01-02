import * as THREE from 'three';
import { applyIK, bakeClips, SecondarySimulation } from '../engine';
import { UI } from './strings';

export interface TimelinePanelOptions {
  /** Called when the user clicks an IK target chip in the timeline header. */
  onSelectIKTarget?: (object: THREE.Object3D) => void;
  /** Called after the physics simulation is baked into the timeline clips. */
  onBakePhysics?: (clips: THREE.AnimationClip[]) => void;
}

const ICON_PLAY =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4.2 2.4v11.2L13.4 8 4.2 2.4Z" fill="currentColor"/></svg>';
const ICON_PAUSE =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3.4" y="2.6" width="3.3" height="10.8" rx="0.9" fill="currentColor"/><rect x="9.3" y="2.6" width="3.3" height="10.8" rx="0.9" fill="currentColor"/></svg>';
const ICON_REWIND =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 2.4h1.8v11.2H3zM13.2 2.8v10.4L5.8 8l7.4-5.2Z" fill="currentColor"/></svg>';

/** AnimationMixer playback controls: clip selection, transport, scrubbing, speed, and looping. */
export class TimelinePanel {
  private readonly root: HTMLElement;
  private readonly body: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly badge: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly rewindButton: HTMLButtonElement;
  private readonly clipSelect: HTMLSelectElement;
  private readonly scrub: HTMLInputElement;
  private readonly speedSelect: HTMLSelectElement;
  private readonly loopToggle: HTMLInputElement;
  private readonly currentTime: HTMLElement;
  private readonly totalTime: HTMLElement;
  private readonly trackCount: HTMLElement;
  private readonly physicsToggle: HTMLButtonElement;
  private readonly bakePhysicsButton: HTMLButtonElement;
  private readonly ikRow: HTMLElement;
  private readonly ikList: HTMLElement;

  private objectRoot: THREE.Object3D | null = null;
  private clips: THREE.AnimationClip[] = [];
  private mixer: THREE.AnimationMixer | null = null;
  private actions: THREE.AnimationAction[] = [];
  private activeIndex = -1;
  private activeAction: THREE.AnimationAction | null = null;
  private playing = false;
  private speed = 1;
  private loop = true;
  private resumeAfterScrub = false;
  private physicsEnabled = false;
  private simulation: SecondarySimulation | null = null;
  private readonly options: TimelinePanelOptions;

  constructor(container: HTMLElement, options: TimelinePanelOptions = {}) {
    this.options = options;
    container.innerHTML = `
      <section class="timeline-panel">
        <header class="panel-head timeline-head">
          <div class="panel-title-block">
            <span class="panel-eyebrow">${UI.timeline.eyebrow}</span>
            <h2 class="panel-title">${UI.timeline.title}</h2>
          </div>
          <span class="clip-badge">${UI.timeline.clips(0)}</span>
        </header>
        <div class="timeline-body">
          <div class="transport-row">
            <button class="transport-button play-button" type="button" title="${UI.timeline.play.title('Space')}" aria-label="${UI.timeline.play.aria}">${ICON_PLAY}</button>
            <button class="transport-button rewind-button" type="button" title="${UI.timeline.restart.title}" aria-label="${UI.timeline.restart.aria}">${ICON_REWIND}</button>
            <select class="clip-select" aria-label="${UI.timeline.clipAria}"></select>
            <div class="time-readout"><span class="time-current">0.00</span><span class="time-total">/ 0.00s</span></div>
          </div>
          <input class="timeline-scrub" type="range" min="0" max="1" step="0.001" value="0" aria-label="${UI.timeline.scrubAria}" />
          <div class="timeline-options">
            <label class="option-field">
              <span>${UI.timeline.options.speed}</span>
              <select class="speed-select" aria-label="${UI.timeline.options.speedAria}">
                ${UI.timeline.options.speeds
                  .map(
                    (speed) =>
                      `<option value="${speed.value}"${speed.value === '1' ? ' selected' : ''}>${speed.label}</option>`,
                  )
                  .join('')}
              </select>
            </label>
            <label class="toggle-field">
              <input class="loop-toggle" type="checkbox" checked />
              <span class="toggle-ui"></span>
              <span>${UI.timeline.options.loop}</span>
            </label>
            <button class="physics-toggle" type="button" aria-pressed="false" title="${UI.timeline.physics.title}">${UI.timeline.physics.label}</button>
            <button class="physics-toggle bake-physics" type="button" title="Bake the physical simulation into keyframe tracks">Bake Physics</button>
            <span class="track-count"></span>
          </div>
          <div class="ik-target-row" hidden>
            <span class="ik-target-label">${UI.timeline.ik.label}</span>
            <div class="ik-target-list"></div>
          </div>
        </div>
        <div class="timeline-empty" hidden>
          <p>${UI.timeline.empty.title}</p>
          <span>${UI.timeline.empty.hint}</span>
        </div>
      </section>`;
    this.root = container.querySelector('.timeline-panel') as HTMLElement;
    this.body = container.querySelector('.timeline-body') as HTMLElement;
    this.empty = container.querySelector('.timeline-empty') as HTMLElement;
    this.badge = container.querySelector('.clip-badge') as HTMLElement;
    this.playButton = container.querySelector('.play-button') as HTMLButtonElement;
    this.rewindButton = container.querySelector('.rewind-button') as HTMLButtonElement;
    this.clipSelect = container.querySelector('.clip-select') as HTMLSelectElement;
    this.scrub = container.querySelector('.timeline-scrub') as HTMLInputElement;
    this.speedSelect = container.querySelector('.speed-select') as HTMLSelectElement;
    this.loopToggle = container.querySelector('.loop-toggle') as HTMLInputElement;
    this.currentTime = container.querySelector('.time-current') as HTMLElement;
    this.totalTime = container.querySelector('.time-total') as HTMLElement;
    this.trackCount = container.querySelector('.track-count') as HTMLElement;
    this.physicsToggle = container.querySelector('.physics-toggle') as HTMLButtonElement;
    this.bakePhysicsButton = container.querySelector('.bake-physics') as HTMLButtonElement;
    this.ikRow = container.querySelector('.ik-target-row') as HTMLElement;
    this.ikList = container.querySelector('.ik-target-list') as HTMLElement;

    this.physicsToggle.addEventListener('click', () => this.setPhysicsEnabled(!this.physicsEnabled));
    this.bakePhysicsButton.addEventListener('click', () => this.bakePhysics());
    this.playButton.addEventListener('click', () => this.togglePlay());
    this.rewindButton.addEventListener('click', () => this.rewind());
    this.clipSelect.addEventListener('change', () => {
      this.activateClip(Number(this.clipSelect.value), true);
    });
    this.speedSelect.addEventListener('change', () => {
      this.speed = Number(this.speedSelect.value) || 1;
    });
    this.loopToggle.addEventListener('change', () => this.setLoop(this.loopToggle.checked));
    this.scrub.addEventListener('input', () => this.onScrubInput());
    this.scrub.addEventListener('change', () => this.onScrubEnd());
  }

  /** Binds a new asset and recreates the mixer. Plays the first clip automatically. */
  attach(root: THREE.Object3D | null, clips: THREE.AnimationClip[]): void {
    this.disposeSimulation();
    this.physicsEnabled = false;
    this.updatePhysicsButton();
    if (this.mixer) {
      this.mixer.removeEventListener('finished', this.handleFinished);
      this.mixer.stopAllAction();
      if (this.objectRoot) this.mixer.uncacheRoot(this.objectRoot);
      this.mixer = null;
    }
    this.objectRoot = root;
    this.clips = clips;
    this.actions = [];
    this.activeAction = null;
    this.activeIndex = -1;
    this.playing = false;
    this.resumeAfterScrub = false;

    this.clipSelect.replaceChildren();
    this.setupIKTargets(root);
    this.badge.textContent = UI.timeline.clips(clips.length);
    if (!root || clips.length === 0) {
      this.body.hidden = true;
      this.empty.hidden = false;
      this.root.classList.add('is-empty');
      this.updateTransport();
      return;
    }

    this.root.classList.remove('is-empty');
    this.body.hidden = false;
    this.empty.hidden = true;
    this.mixer = new THREE.AnimationMixer(root);
    this.mixer.addEventListener('finished', this.handleFinished);
    const fragment = document.createDocumentFragment();
    clips.forEach((clip, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = clip.name;
      fragment.append(option);
    });
    this.clipSelect.append(fragment);
    this.activateClip(0, true);
    if (root) applyIK(root);
  }

  /** Advances playback and optional physics preview. Call once per rendered frame with delta seconds. */
  update(delta: number): void {
    if (this.playing && this.mixer && this.activeAction) {
      this.mixer.update(delta * this.speed);
      this.syncTimeUI();
    }
    if (this.objectRoot) applyIK(this.objectRoot, true);
    if (this.physicsEnabled && this.simulation) this.simulation.step(delta);
  }

  setPhysicsEnabled(enabled: boolean): void {
    if (enabled === this.physicsEnabled) return;
    if (enabled && this.objectRoot) {
      this.disposeSimulation();
      this.simulation = new SecondarySimulation(this.objectRoot, { autoRegister: true });
      this.physicsEnabled = true;
    } else {
      this.disposeSimulation();
      this.physicsEnabled = false;
    }
    this.updatePhysicsButton();
  }

  togglePhysics(): void {
    this.setPhysicsEnabled(!this.physicsEnabled);
  }

  getPhysicsEnabled(): boolean {
    return this.physicsEnabled;
  }

  /** Bakes the secondary physics simulation into the attached clips in place. */
  bakePhysics(options: { fps?: number } = {}): boolean {
    if (!this.objectRoot || this.clips.length === 0) return false;
    this.setPhysicsEnabled(false);
    this.playing = false;
    const activeName = this.activeClip?.name ?? null;
    const baked = bakeClips(this.objectRoot, this.clips, options);
    this.clips.splice(0, this.clips.length, ...baked);
    this.attach(this.objectRoot, this.clips);
    if (activeName) this.playClip(activeName);
    this.pause();
    this.options.onBakePhysics?.(baked);
    return true;
  }

  togglePlay(): void {
    if (!this.mixer || !this.activeAction || !this.activeClip) return;
    if (this.playing) {
      this.playing = false;
    } else {
      if (!this.loop && this.activeAction.time >= this.activeClip.duration - 0.001) {
        this.mixer.setTime(0);
      }
      this.activeAction.enabled = true;
      this.activeAction.paused = false;
      this.activeAction.play();
      this.playing = true;
    }
    this.updateTransport();
  }

  /** Pauses playback without changing the current time. */
  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.resumeAfterScrub = false;
    this.updateTransport();
  }

  /** Moves the active clip to an exact time in seconds (paused or playing). */
  seek(seconds: number): void {
    if (!this.mixer || !this.activeAction || !this.activeClip) return;
    const time = THREE.MathUtils.clamp(Number.isFinite(seconds) ? seconds : 0, 0, this.activeClip.duration);
    this.mixer.setTime(time);
    if (this.objectRoot) applyIK(this.objectRoot, true);
    this.syncTimeUI();
  }

  rewind(): void {
    if (!this.mixer || !this.activeAction) return;
    this.resumeAfterScrub = false;
    this.mixer.setTime(0);
    if (this.objectRoot) applyIK(this.objectRoot, true);
    this.syncTimeUI();
    this.updateTransport();
  }

  /** Selects a clip by name. Returns false when no such clip exists. */
  playClip(name: string): boolean {
    const index = this.clips.findIndex((clip) => clip.name === name);
    if (index < 0) return false;
    this.activateClip(index, true);
    return true;
  }

  /** Current transport state, useful for inspection, tests, and the agent bridge. */
  getState(): {
    clip: string | null;
    time: number;
    duration: number;
    playing: boolean;
    loop: boolean;
    speed: number;
  } {
    const duration = this.activeClip?.duration ?? 0;
    const time = THREE.MathUtils.clamp(this.activeAction?.time ?? 0, 0, duration);
    return {
      clip: this.activeClip?.name ?? null,
      time,
      duration,
      playing: this.playing,
      loop: this.loop,
      speed: this.speed,
    };
  }

  private get activeClip(): THREE.AnimationClip | null {
    return this.clips[this.activeIndex] ?? null;
  }

  private activateClip(index: number, autoplay: boolean): void {
    if (!this.mixer || !this.clips[index]) return;
    this.playing = false;
    this.resumeAfterScrub = false;
    this.mixer.stopAllAction();
    this.activeIndex = index;
    this.clipSelect.value = String(index);
    const clip = this.clips[index];
    this.loop = clip.userData?.loop !== false;
    this.loopToggle.checked = this.loop;
    this.activeAction = this.actions[index] ?? this.mixer.clipAction(clip, this.objectRoot!);
    this.actions[index] = this.activeAction;
    this.applyLoop();
    this.activeAction.reset().play();
    this.mixer.setTime(0);
    if (this.objectRoot) applyIK(this.objectRoot, true);
    this.playing = autoplay;
    this.scrub.min = '0';
    this.scrub.max = String(Math.max(clip.duration - 0.001, 0));
    this.scrub.step = '0.001';
    this.totalTime.textContent = `/ ${clip.duration.toFixed(2)}s`;
    this.trackCount.textContent = UI.timeline.tracks(clip.tracks.length);
    this.clipSelect.disabled = this.clips.length < 2;
    this.syncTimeUI();
    this.updateTransport();
  }

  private applyLoop(): void {
    if (!this.activeAction) return;
    this.activeAction.setLoop(this.loop ? THREE.LoopRepeat : THREE.LoopOnce, this.loop ? Infinity : 1);
    this.activeAction.clampWhenFinished = !this.loop;
  }

  private setLoop(enabled: boolean): void {
    if (!this.mixer || !this.activeAction) return;
    const time = Math.min(this.activeAction.time, Math.max((this.activeClip?.duration ?? 0) - 0.001, 0));
    this.loop = enabled;
    this.applyLoop();
    this.activeAction.reset().play();
    this.mixer.setTime(time);
    if (this.objectRoot) applyIK(this.objectRoot, true);
    this.syncTimeUI();
    this.updateTransport();
  }

  private onScrubInput(): void {
    if (!this.mixer || !this.activeAction) return;
    if (this.playing) {
      this.playing = false;
      this.resumeAfterScrub = true;
    }
    this.mixer.setTime(Number(this.scrub.value));
    if (this.objectRoot) applyIK(this.objectRoot, true);
    this.syncTimeUI();
    this.updateTransport();
  }

  private onScrubEnd(): void {
    if (this.resumeAfterScrub) {
      this.resumeAfterScrub = false;
      this.playing = true;
      this.updateTransport();
    }
  }

  private handleFinished = (event: { action?: THREE.AnimationAction }): void => {
    if (event.action !== this.activeAction) return;
    this.playing = false;
    this.updateTransport();
    this.syncTimeUI();
  };

  private syncTimeUI(): void {
    const duration = this.activeClip?.duration ?? 0;
    const time = THREE.MathUtils.clamp(this.activeAction?.time ?? 0, 0, duration);
    this.scrub.value = String(Math.min(time, Number(this.scrub.max)));
    this.scrub.style.setProperty('--progress', `${duration > 0 ? (time / duration) * 100 : 0}%`);
    this.currentTime.textContent = time.toFixed(2);
    if (this.activeClip) this.totalTime.textContent = `/ ${duration.toFixed(2)}s`;
  }

  private setupIKTargets(root: THREE.Object3D | null): void {
    this.ikList.replaceChildren();
    const targets: THREE.Object3D[] = [];
    root?.traverse((object) => {
      if (object.userData.ikTarget) targets.push(object);
    });
    this.ikRow.hidden = targets.length === 0;
    for (const target of targets) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ik-target-chip';
      button.textContent = target.name;
      button.title = `${UI.timeline.ik.hint} (${target.name})`;
      button.addEventListener('click', () => this.options.onSelectIKTarget?.(target));
      this.ikList.append(button);
    }
  }

  private disposeSimulation(): void {
    if (this.simulation) {
      this.simulation.dispose();
      this.simulation = null;
    }
    this.physicsEnabled = false;
    this.updatePhysicsButton();
  }

  private updatePhysicsButton(): void {
    this.physicsToggle.classList.toggle('is-active', this.physicsEnabled);
    this.physicsToggle.setAttribute('aria-pressed', String(this.physicsEnabled));
  }

  private updateTransport(): void {
    this.playButton.innerHTML = this.playing ? ICON_PAUSE : ICON_PLAY;
    const label = this.playing ? UI.timeline.pause.title('Space') : UI.timeline.play.title('Space');
    const aria = this.playing ? UI.timeline.pause.aria : UI.timeline.play.aria;
    this.playButton.title = label;
    this.playButton.setAttribute('aria-label', aria);
    this.playButton.classList.toggle('is-playing', this.playing);
  }
}
