export type BackgroundMode = 'flow' | 'local' | 'bing';
export type ActivityView = 'heatmap' | 'calendar';
/** Zero-based scene index: 0 = cover, 1 = centred home, 2 = split layout. */
export type OpeningStage = 0 | 1 | 2;

export interface VaultHomeSettings {
  /** Vault-relative image path, an http(s) URL, or empty for the bundled mark. */
  vaultImage: string;
  /** Empty means "use the vault's live name". */
  titleOverride: string;
  backgroundMode: BackgroundMode;
  /** When false the scene shows a plain theme-colored page and stops all background timers. */
  backgroundEnabled: boolean;
  /** Seconds between automatic background changes. */
  backgroundInterval: number;
  /** Empty means the whole vault (hidden folders are always excluded). */
  wallpaperFolder: string;
  wallpaperShuffle: boolean;
  openOnStartup: boolean;
  focusSearchOnOpen: boolean;
  showClock: boolean;
  reduceMotion: boolean;
  /** The last activity presentation chosen with the tabs under the search bar. */
  activityView: ActivityView;
  /** Which scene a newly opened homepage starts on. */
  openingStage: OpeningStage;
}

export const DEFAULT_SETTINGS: Readonly<VaultHomeSettings> = Object.freeze({
  vaultImage: '',
  titleOverride: '',
  backgroundMode: 'flow',
  backgroundEnabled: true,
  backgroundInterval: 24,
  wallpaperFolder: '',
  wallpaperShuffle: true,
  openOnStartup: true,
  focusSearchOnOpen: true,
  showClock: true,
  reduceMotion: false,
  activityView: 'heatmap',
  openingStage: 0,
});

export const IMAGE_EXTENSIONS = [
  'bmp',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'svg',
  'webp',
  'avif',
] as const;

export const WALLPAPER_EXTENSIONS = [...IMAGE_EXTENSIONS] as readonly string[];

export const MIN_INTERVAL_SECONDS = 5;
export const MAX_INTERVAL_SECONDS = 600;

const IMAGE_EXTENSION_SET = new Set<string>(IMAGE_EXTENSIONS);
const WALLPAPER_EXTENSION_SET = new Set<string>(WALLPAPER_EXTENSIONS);
const BACKGROUND_MODES = new Set<BackgroundMode>(['flow', 'local', 'bing']);
const ACTIVITY_VIEWS = new Set<ActivityView>(['heatmap', 'calendar']);
const OPENING_STAGES = new Set<number>([0, 1, 2]);

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function extensionOf(path: string): string {
  const clean = path.split(/[?#]/, 1)[0] ?? path;
  const base = clean.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot === -1 ? '' : base.slice(dot + 1).toLowerCase();
}

export function isImagePath(path: string): boolean {
  return IMAGE_EXTENSION_SET.has(extensionOf(path));
}

export function isWallpaperPath(path: string): boolean {
  return WALLPAPER_EXTENSION_SET.has(extensionOf(path));
}

export function clampInterval(value: unknown, fallback = DEFAULT_SETTINGS.backgroundInterval): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(MAX_INTERVAL_SECONDS, Math.max(MIN_INTERVAL_SECONDS, Math.round(numeric)));
}

/** Keep settings safe even when data.json was edited by hand or came from an older version. */
export function sanitizeSettings(raw: unknown): VaultHomeSettings {
  const source = raw && typeof raw === 'object' ? (raw as Partial<Record<keyof VaultHomeSettings, unknown>>) : {};
  const mode = source.backgroundMode;
  const activityView = source.activityView;
  const openingStage = source.openingStage;
  return {
    vaultImage: asString(source.vaultImage, DEFAULT_SETTINGS.vaultImage).trim(),
    titleOverride: asString(source.titleOverride, DEFAULT_SETTINGS.titleOverride).trim(),
    backgroundMode:
      typeof mode === 'string' && BACKGROUND_MODES.has(mode as BackgroundMode)
        ? (mode as BackgroundMode)
        : DEFAULT_SETTINGS.backgroundMode,
    backgroundEnabled: asBoolean(source.backgroundEnabled, DEFAULT_SETTINGS.backgroundEnabled),
    backgroundInterval: clampInterval(source.backgroundInterval, DEFAULT_SETTINGS.backgroundInterval),
    wallpaperFolder: asString(source.wallpaperFolder, DEFAULT_SETTINGS.wallpaperFolder)
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, ''),
    wallpaperShuffle: asBoolean(source.wallpaperShuffle, DEFAULT_SETTINGS.wallpaperShuffle),
    openOnStartup: asBoolean(source.openOnStartup, DEFAULT_SETTINGS.openOnStartup),
    focusSearchOnOpen: asBoolean(source.focusSearchOnOpen, DEFAULT_SETTINGS.focusSearchOnOpen),
    showClock: asBoolean(source.showClock, DEFAULT_SETTINGS.showClock),
    reduceMotion: asBoolean(source.reduceMotion, DEFAULT_SETTINGS.reduceMotion),
    activityView:
      typeof activityView === 'string' && ACTIVITY_VIEWS.has(activityView as ActivityView)
        ? (activityView as ActivityView)
        : DEFAULT_SETTINGS.activityView,
    openingStage:
      typeof openingStage === 'number' && OPENING_STAGES.has(openingStage)
        ? (openingStage as OpeningStage)
        : DEFAULT_SETTINGS.openingStage,
  };
}

export interface WallpaperCandidate {
  path: string;
  extension?: string;
}

/**
 * Pick images for the local slideshow. A non-empty folder can also be a single image path.
 * Hidden folders (including .obsidian) never become wallpapers.
 */
export function pickWallpaperPaths<T extends WallpaperCandidate>(
  files: readonly T[],
  folder: string,
  excluded: readonly string[] = [],
): T[] {
  const normalizedFolder = folder.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const excludedPaths = new Set(
    excluded.map((path) => path.replace(/\\/g, '/').replace(/^\/+/, '')),
  );
  return files.filter((file) => {
    const path = file.path.replace(/\\/g, '/');
    if (excludedPaths.has(path.replace(/^\/+/, ''))) return false;
    const ext = (file.extension ?? extensionOf(path)).toLowerCase();
    if (!isWallpaperPath(`x.${ext}`)) return false;
    if (path.split('/').some((segment) => segment.startsWith('.'))) return false;
    if (!normalizedFolder) return true;
    return path === normalizedFolder || path.startsWith(`${normalizedFolder}/`);
  });
}

export function shuffleCopy<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const swap = result[i] as T;
    result[i] = result[j] as T;
    result[j] = swap;
  }
  return result;
}
