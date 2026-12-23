import { isImagePath } from './settings-model';

/** A cover stored inside the plugin directory is referenced as plugin:assets/<file>. */
export const PLUGIN_ASSET_PREFIX = 'plugin:';
export const PLUGIN_ASSET_FOLDER = 'assets';

export function makePluginAssetReference(relativePath: string): string {
  return `${PLUGIN_ASSET_PREFIX}${relativePath.replace(/\\/g, '/').replace(/^\/+/, '')}`;
}

/**
 * Return the safe, relative image path for a plugin-stored cover, or null when
 * the value is a vault path, URL, or an invalid plugin reference.
 */
export function parsePluginAssetReference(value: string): string | null {
  const raw = value.trim();
  if (!raw.startsWith(PLUGIN_ASSET_PREFIX)) return null;
  const relative = raw.slice(PLUGIN_ASSET_PREFIX.length).replace(/\\/g, '/');
  if (!relative.startsWith(`${PLUGIN_ASSET_FOLDER}/`)) return null;
  if (relative.startsWith('/') || /[\0?#]/.test(relative)) return null;
  const segments = relative.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
  if (!isImagePath(relative)) return null;
  return relative;
}

export function isPluginAssetReference(value: string): boolean {
  return parsePluginAssetReference(value) !== null;
}
