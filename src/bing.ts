export interface BingWallpaper {
  url: string;
  title: string;
  copyright: string;
  date: string;
}

export const BING_ARCHIVE_URL =
  'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN';

/** Parse Bing's public daily-wallpaper feed defensively. */
export function parseBingWallpapers(payload: unknown): BingWallpaper[] {
  if (!payload || typeof payload !== 'object') return [];
  const images = (payload as { images?: unknown }).images;
  if (!Array.isArray(images)) return [];

  const result: BingWallpaper[] = [];
  const seen = new Set<string>();
  for (const entry of images) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const rawUrl = typeof item.url === 'string' ? item.url : '';
    if (!rawUrl) continue;
    let url: URL;
    try {
      url = new URL(rawUrl, 'https://www.bing.com/');
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    const href = url.toString();
    if (seen.has(href)) continue;
    seen.add(href);
    result.push({
      url: href,
      title: typeof item.title === 'string' ? item.title : '',
      copyright: typeof item.copyright === 'string' ? item.copyright : '',
      date: typeof item.startdate === 'string' ? item.startdate : '',
    });
  }
  return result;
}
