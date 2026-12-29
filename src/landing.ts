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
