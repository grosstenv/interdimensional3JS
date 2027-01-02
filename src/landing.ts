import './landing.css';

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to the legacy selection path below.
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}

const STUDIO_MOBILE_QUERY = window.matchMedia('(max-width: 768px)');
const MOBILE_USER_AGENT = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Windows Phone/i;

function isMobileDevice(): boolean {
  return STUDIO_MOBILE_QUERY.matches || MOBILE_USER_AGENT.test(navigator.userAgent);
}

const studioFrame = document.querySelector<HTMLIFrameElement>('.live-body iframe');
const mobileStudioUrl = document.getElementById('mobile-studio-url');
let studioFrameLoaded = false;

function syncStudioForDevice(): void {
  const mobile = isMobileDevice();
  document.documentElement.classList.toggle('is-mobile-device', mobile);

  if (!studioFrame) return;

  if (mobile) {
    if (studioFrameLoaded) {
      studioFrame.removeAttribute('src');
      studioFrameLoaded = false;
    }
    return;
  }

  if (!studioFrameLoaded) {
    const target = studioFrame.dataset.src;
    if (target) {
      studioFrame.src = target;
      studioFrameLoaded = true;
    }
  }
}

if (mobileStudioUrl) {
  try {
    mobileStudioUrl.textContent = new URL('./studio.html', window.location.href).href;
  } catch {
    mobileStudioUrl.textContent = './studio.html';
  }
}

syncStudioForDevice();
if (typeof STUDIO_MOBILE_QUERY.addEventListener === 'function') {
  STUDIO_MOBILE_QUERY.addEventListener('change', syncStudioForDevice);
}

const NEW_FEATURE_LABELS: Record<string, string> = {
  physics: 'physics.bakeClips clip baking',
  ik: 'CCD IK poleTarget + joint constraints',
  sockets: 'studio.socket world-space mount points',
  'self-check': 'userData.allowOverlapWith overlap exceptions',
};

for (const card of document.querySelectorAll<HTMLElement>('[data-new-feature]')) {
  const label = NEW_FEATURE_LABELS[card.dataset.newFeature ?? ''];
  if (!label) continue;
  const tags = card.querySelector<HTMLUListElement>('.feature-tags');
  if (!tags) continue;
  const badge = document.createElement('li');
  badge.textContent = 'New';
  badge.title = label;
  badge.setAttribute('aria-label', `New feature: ${label}`);
  badge.style.fontWeight = '700';
  tags.prepend(badge);
}

const resetTimers = new WeakMap<HTMLButtonElement, number>();

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-target]')) {
  const baseLabel = button.textContent?.trim() || 'Copy';
  button.dataset.label = baseLabel;
  button.addEventListener('click', () => {
    const targetId = button.dataset.copyTarget;
    const target = targetId ? document.getElementById(targetId) : null;
    if (!target) return;
    const text = target.textContent?.trim() ?? '';
    void copyText(text).then((copied) => {
      const previous = resetTimers.get(button);
      if (previous !== undefined) window.clearTimeout(previous);
      button.textContent = copied ? 'Copied ✓' : 'Press Ctrl+C';
      button.classList.toggle('is-copied', copied);
      button.classList.add('is-feedback');
      const timer = window.setTimeout(() => {
        button.textContent = baseLabel;
        button.classList.remove('is-copied', 'is-feedback');
        resetTimers.delete(button);
      }, 1600);
      resetTimers.set(button, timer);
    });
  });
}
