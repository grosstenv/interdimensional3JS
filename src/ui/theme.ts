export type ThemeMode = 'auto' | 'dark' | 'light';
export type ResolvedTheme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'interdimensional.theme';

const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: '#0e1014',
  light: '#eef2f7',
};

function isThemeMode(value: string | null): value is ThemeMode {
  return value === 'auto' || value === 'dark' || value === 'light';
}

function readStoredTheme(): ThemeMode {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeMode(value) ? value : 'auto';
  } catch {
    return 'auto';
  }
}

function writeStoredTheme(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Storage can be unavailable in private or restricted contexts.
  }
}

/**
 * Resolves Auto/Dark/Light, follows the OS color-scheme while in Auto, and
 * persists the selected mode in localStorage.
 */
export class ThemeController {
  private mode: ThemeMode = 'auto';
  private resolved: ResolvedTheme = 'dark';
  private readonly media = window.matchMedia('(prefers-color-scheme: light)');
  onChange?: (mode: ThemeMode, resolved: ResolvedTheme) => void;

  constructor() {
    this.media.addEventListener('change', this.handleMediaChange);
  }

  init(): ResolvedTheme {
    this.mode = readStoredTheme();
    this.apply(false);
    return this.resolved;
  }

  getMode(): ThemeMode {
    return this.mode;
  }

  getResolved(): ResolvedTheme {
    return this.resolved;
  }

  setMode(mode: ThemeMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    writeStoredTheme(mode);
    this.apply(true);
  }

  dispose(): void {
    this.media.removeEventListener('change', this.handleMediaChange);
  }

  private resolve(): ResolvedTheme {
    if (this.mode === 'auto') return this.media.matches ? 'light' : 'dark';
    return this.mode;
  }

  private apply(notify: boolean): void {
    this.resolved = this.resolve();
    const root = document.documentElement;
    root.dataset.theme = this.resolved;
    root.style.colorScheme = this.resolved;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = THEME_COLORS[this.resolved];
    if (notify) this.onChange?.(this.mode, this.resolved);
  }

  private handleMediaChange = (): void => {
    if (this.mode !== 'auto') return;
    this.apply(true);
  };
}
