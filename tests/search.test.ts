import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeRanges,
  parseQuery,
  parentFolder,
  searchNotes,
  type SearchNote,
} from '../src/search';

// All titles and paths below are synthetic test fixtures.
const notes: SearchNote[] = [
  {
    path: '项目/星河计划.md',
    title: '星河计划',
    aliases: ['Project Nova', '探险'],
    headings: ['一、目标与范围', '里程碑'],
    tags: ['#项目', '#计划', '#探险'],
  },
  {
    path: '项目/灯塔计划手册.md',
    title: '灯塔计划手册',
    aliases: ['Beacon Guide', '导航'],
    headings: ['一、照明与标记', '维护方式'],
    tags: ['#项目', '#计划'],
  },
  {
    path: '方法/写作笔记.md',
    title: '写作笔记',
    aliases: ['写法指南'],
    headings: ['一、强调与标记类', '标记方式'],
    tags: ['#符号', '#方法'],
  },
  {
    path: 'Inbox/Field Note.md',
    title: 'Field Note',
    aliases: [],
    headings: [],
    tags: [],
  },
];

test('parseQuery understands quotes and search operators', () => {
  assert.deepEqual(parseQuery('星河 tag:#项目 "计划 手册" path:"项目" title:目标'), [
    { kind: 'any', value: '星河' },
    { kind: 'tag', value: '项目' },
    { kind: 'any', value: '计划 手册' },
    { kind: 'path', value: '项目' },
    { kind: 'title', value: '目标' },
  ]);
  assert.deepEqual(parseQuery('#符号 file:笔记'), [
    { kind: 'tag', value: '符号' },
    { kind: 'title', value: '笔记' },
  ]);
  assert.deepEqual(parseQuery('   '), []);
  // An operator waiting for its value is not yet a valid query; the UI keeps
  // the popover closed and the submit button disabled until a term is typed.
  assert.deepEqual(parseQuery('tag:'), []);
  assert.deepEqual(parseQuery('title:   '), []);
});

test('query bar matches note titles and ranks title hits first', () => {
  assert.equal(searchNotes('星河', notes)[0]?.title, '星河计划');
  const hits = searchNotes('计划', notes);
  assert.ok(hits.length >= 2);
  assert.equal(hits[0]?.field, 'title');
  assert.equal(hits[0]?.context, '项目');
  assert.deepEqual(hits[0]?.titleRanges, [[2, 4]]);
  const titles = hits.map((hit) => hit.title);
  assert.ok(titles.includes('灯塔计划手册'));
  assert.equal(titles.includes('写作笔记'), false);
});

test('aliases, headings, tags, and paths are searched as separate fields', () => {
  const aliasHit = searchNotes('nova', notes)[0];
  assert.equal(aliasHit?.title, '星河计划');
  assert.equal(aliasHit?.field, 'alias');
  assert.equal(aliasHit?.context, 'Project Nova');

  const headingHit = searchNotes('强调与标记', notes)[0];
  assert.equal(headingHit?.title, '写作笔记');
  assert.equal(headingHit?.field, 'heading');
  assert.equal(headingHit?.context, '一、强调与标记类');

  const plainTag = searchNotes('#项目', notes);
  assert.deepEqual(new Set(plainTag.map((hit) => hit.title)), new Set(['星河计划', '灯塔计划手册']));
  assert.ok(plainTag.every((hit) => hit.field === 'tag' && hit.context === '#项目'));

  const operatorTag = searchNotes('tag:方法', notes);
  assert.deepEqual(operatorTag.map((hit) => hit.title), ['写作笔记']);

  const pathHit = searchNotes('path:项目', notes);
  assert.equal(pathHit.length, 2);
  assert.ok(pathHit.every((hit) => hit.field === 'path' && hit.context === '项目'));

  const singleTitle = searchNotes('title:写作', notes);
  assert.deepEqual(singleTitle.map((hit) => hit.title), ['写作笔记']);
});

test('multiple terms are ANDed and can mix fields', () => {
  assert.deepEqual(searchNotes('path:项目 星河', notes).map((hit) => hit.title), [
    '星河计划',
  ]);
  assert.deepEqual(searchNotes('计划 tag:探险', notes).map((hit) => hit.title), [
    '星河计划',
  ]);
  assert.deepEqual(searchNotes('星河 不存在', notes), []);
  assert.deepEqual(searchNotes('tag:不存在', notes), []);
});

test('ordered-subsequence fuzzy matching works for short or partial input', () => {
  const hits = searchNotes('星划', notes);
  assert.equal(hits[0]?.title, '星河计划');
  assert.deepEqual(hits[0]?.titleRanges, [[0, 1], [3, 4]]);

  const english = searchNotes('fnote', notes);
  assert.equal(english[0]?.title, 'Field Note');
  assert.equal(english[0]?.field, 'title');
  assert.deepEqual(english[0]?.titleRanges, [[0, 1], [6, 10]]);
});

test('highlight ranges are clipped, sorted, and merged', () => {
  assert.deepEqual(mergeRanges([[6, 8], [0, 2], [2, 4], [4, 5]]), [[0, 5], [6, 8]]);
  assert.deepEqual(mergeRanges([]), []);

  const [hit] = searchNotes('note', notes);
  assert.deepEqual(hit?.titleRanges, [[6, 10]]);
});

test('empty queries, limits, and folder helper behave predictably', () => {
  assert.deepEqual(searchNotes('', notes), []);
  assert.deepEqual(searchNotes('   ', notes), []);
  assert.deepEqual(searchNotes('计划', notes, 0), []);
  assert.equal(searchNotes('计划', notes, 1).length, 1);
  assert.equal(parentFolder('项目/星河计划.md'), '项目');
  assert.equal(parentFolder('根目录笔记.md'), '');
});
