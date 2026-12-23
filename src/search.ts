export type SearchField = 'title' | 'alias' | 'heading' | 'tag' | 'path';
export type QueryKind = 'any' | 'title' | 'tag' | 'path';
export type Range = [number, number];

export interface ParsedTerm {
  kind: QueryKind;
  value: string;
}

export interface SearchNote {
  path: string;
  title: string;
  aliases: string[];
  headings: string[];
  tags: string[];
}

export interface SearchHit extends SearchNote {
  score: number;
  /** The most useful non-title field that matched, or title as a fallback. */
  field: SearchField;
  context: string;
  titleRanges: Range[];
}

interface TextMatch {
  score: number;
  ranges: Range[];
}

interface FieldOption {
  field: SearchField;
  text: string;
  weight: number;
  context: string;
}

const WEIGHTS: Record<SearchField, number> = {
  title: 120,
  alias: 66,
  heading: 48,
  path: 36,
  tag: 30,
};

const TERM_PATTERN = /(?:([a-zA-Z]+):)?"([^"]+)"|(\S+)/g;
const BOUNDARY_PATTERN = /[\s\-_/·.,，。:：]/;

function stripHash(tag: string): string {
  return tag.replace(/^#+/, '');
}

export function parentFolder(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  parts.pop();
  return parts.join('/');
}

export function parseQuery(query: string): ParsedTerm[] {
  const terms: ParsedTerm[] = [];
  TERM_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TERM_PATTERN.exec(query)) !== null) {
    const explicitPrefix = match[1]?.toLocaleLowerCase();
    const raw = (match[2] ?? match[3] ?? '').trim();
    if (!raw) continue;

    let kind: QueryKind = 'any';
    let value = raw;
    if (explicitPrefix) {
      if (explicitPrefix === 'tag') kind = 'tag';
      else if (explicitPrefix === 'path') kind = 'path';
      else if (explicitPrefix === 'title' || explicitPrefix === 'file') kind = 'title';
    } else {
      const colon = raw.indexOf(':');
      if (colon > 0) {
        const prefix = raw.slice(0, colon).toLocaleLowerCase();
        if (prefix === 'tag') {
          kind = 'tag';
          value = raw.slice(colon + 1);
        } else if (prefix === 'path') {
          kind = 'path';
          value = raw.slice(colon + 1);
        } else if (prefix === 'title' || prefix === 'file') {
          kind = 'title';
          value = raw.slice(colon + 1);
        }
      }
      if (kind === 'any' && value.startsWith('#') && value.length > 1) {
        kind = 'tag';
      }
    }

    const normalizedValue = (kind === 'tag' ? stripHash(value) : value).trim().toLocaleLowerCase();
    if (normalizedValue) terms.push({ kind, value: normalizedValue });
  }
  return terms;
}

function matchInText(text: string, query: string, weight: number): TextMatch | null {
  const haystack = text.toLocaleLowerCase();
  if (!haystack || !query) return null;

  const direct = haystack.indexOf(query);
  if (direct !== -1) {
    const coverage = query.length / Math.max(1, haystack.length);
    const startsAtBoundary = direct === 0 || BOUNDARY_PATTERN.test(haystack[direct - 1] ?? '');
    const exactBonus = haystack === query ? 28 : 0;
    return {
      score: weight * (1 + coverage * 0.42) + (startsAtBoundary ? 20 : 0) + exactBonus,
      ranges: [[direct, direct + query.length]],
    };
  }

  // A short ordered subsequence gives the bar a forgiving, quick-switcher feel.
  if (query.length < 2) return null;
  let cursor = 0;
  let previous = -2;
  let first = -1;
  let streak = 0;
  let bestStreak = 0;
  const ranges: Range[] = [];
  for (const character of query) {
    const position = haystack.indexOf(character, cursor);
    if (position === -1) return null;
    if (first === -1) first = position;
    streak = position === previous + 1 ? streak + 1 : 1;
    bestStreak = Math.max(bestStreak, streak);
    ranges.push([position, position + 1]);
    previous = position;
    cursor = position + 1;
  }
  const span = previous - first + 1;
  const density = query.length / Math.max(1, span);
  const leadingPenalty = Math.min(first, 12) * 0.3;
  return {
    score: weight * (0.34 + density * 0.3) + bestStreak * 1.5 - leadingPenalty,
    ranges,
  };
}

export function mergeRanges(ranges: readonly Range[]): Range[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Range[] = [];
  for (const range of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && range[0] <= previous[1]) {
      previous[1] = Math.max(previous[1], range[1]);
    } else {
      merged.push([range[0], range[1]]);
    }
  }
  return merged;
}

function fieldOptions(note: SearchNote, term: ParsedTerm): FieldOption[] {
  const title: FieldOption = {
    field: 'title',
    text: note.title,
    weight: WEIGHTS.title,
    context: parentFolder(note.path) || '库根目录',
  };
  const aliases = note.aliases.map<FieldOption>((text) => ({
    field: 'alias',
    text,
    weight: WEIGHTS.alias,
    context: text,
  }));
  const headings = note.headings.map<FieldOption>((text) => ({
    field: 'heading',
    text,
    weight: WEIGHTS.heading,
    context: text,
  }));
  const path: FieldOption = {
    field: 'path',
    text: note.path,
    weight: WEIGHTS.path,
    context: parentFolder(note.path) || note.path,
  };
  const tags = note.tags.map<FieldOption>((text) => ({
    field: 'tag',
    text: stripHash(text),
    weight: WEIGHTS.tag,
    context: text.startsWith('#') ? text : `#${text}`,
  }));

  switch (term.kind) {
    case 'title':
      return [title];
    case 'path':
      return [path];
    case 'tag':
      return tags;
    default:
      return [title, ...aliases, ...headings, path, ...tags];
  }
}

export function searchNotes(
  query: string,
  notes: readonly SearchNote[],
  limit = 8,
): SearchHit[] {
  const terms = parseQuery(query);
  if (terms.length === 0 || limit <= 0) return [];

  const hits: SearchHit[] = [];
  for (const note of notes) {
    let total = 0;
    let contextField: SearchField | null = null;
    let context = '';
    let contextScore = -Infinity;
    let fullyMatched = true;

    for (const term of terms) {
      let best: FieldOption | null = null;
      let bestMatch: TextMatch | null = null;
      for (const option of fieldOptions(note, term)) {
        const match = matchInText(option.text, term.value, option.weight);
        if (match && (!bestMatch || match.score > bestMatch.score)) {
          best = option;
          bestMatch = match;
        }
      }
      if (!best || !bestMatch) {
        fullyMatched = false;
        break;
      }
      total += bestMatch.score;
      if (best.field !== 'title' && bestMatch.score > contextScore) {
        contextField = best.field;
        context = best.context;
        contextScore = bestMatch.score;
      }
    }
    if (!fullyMatched) continue;

    const titleRanges: Range[] = [];
    for (const term of terms) {
      if (term.kind === 'any' || term.kind === 'title') {
        const inTitle = matchInText(note.title, term.value, 1);
        if (inTitle) titleRanges.push(...inTitle.ranges);
      }
    }

    const field = contextField ?? 'title';
    hits.push({
      ...note,
      score: total,
      field,
      context:
        contextField === null
          ? parentFolder(note.path) || '库根目录'
          : context,
      titleRanges: mergeRanges(titleRanges),
    });
  }

  hits.sort(
    (a, b) =>
      b.score - a.score ||
      a.title.length - b.title.length ||
      a.path.localeCompare(b.path),
  );
  return hits.slice(0, limit);
}
