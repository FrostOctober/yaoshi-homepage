import type { CachedMetadata, TFile } from 'obsidian';
import type { SearchNote } from './search';

function textList(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    return value.flatMap((item) => (typeof item === 'string' || typeof item === 'number' ? [String(item)] : []));
  }
  return [];
}

function uniqueNonEmpty(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

/** Convert Obsidian's metadata cache into the small, pure index record used by searchNotes(). */
export function searchNoteFromFile(file: TFile, cache: CachedMetadata | null | undefined): SearchNote {
  const frontmatter = (cache?.frontmatter ?? {}) as Record<string, unknown>;
  const aliases = uniqueNonEmpty([
    ...textList(frontmatter.aliases ?? frontmatter.alias),
  ]);
  const headings = uniqueNonEmpty((cache?.headings ?? []).map((heading) => heading.heading));
  const tags = uniqueNonEmpty(
    [
      ...(cache?.tags ?? []).map((tag) => (tag.tag.startsWith('#') ? tag.tag : `#${tag.tag}`)),
      ...textList(frontmatter.tags ?? frontmatter.tag).map((tag) => {
        const clean = tag.trim().replace(/^#+/, '');
        return `#${clean}`;
      }),
    ],
  );
  return {
    path: file.path,
    title: file.basename,
    aliases,
    headings,
    tags,
  };
}
