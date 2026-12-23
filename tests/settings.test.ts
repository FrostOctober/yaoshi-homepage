import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  clampInterval,
  isImagePath,
  pickWallpaperPaths,
  sanitizeSettings,
  shuffleCopy,
} from '../src/settings-model';

test('sanitizeSettings fills defaults for missing or malformed data', () => {
  assert.deepEqual(sanitizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(sanitizeSettings({ backgroundMode: 'hacked', backgroundInterval: 'nope', showClock: 'yes' }), {
    ...DEFAULT_SETTINGS,
  });
  assert.deepEqual(sanitizeSettings([]), { ...DEFAULT_SETTINGS });
});

test('sanitizeSettings normalizes valid values', () => {
  const result = sanitizeSettings({
    vaultImage: '  主页素材/库图.svg  ',
    titleOverride: '  示例知识库  ',
    backgroundMode: 'local',
    backgroundEnabled: false,
    backgroundInterval: '12',
    wallpaperFolder: '\\\\主页素材\\背景\\',
    wallpaperShuffle: false,
    openOnStartup: false,
    focusSearchOnOpen: false,
    showClock: false,
    reduceMotion: true,
    activityView: 'calendar',
    openingStage: 1,
  });
  assert.deepEqual(result, {
    vaultImage: '主页素材/库图.svg',
    titleOverride: '示例知识库',
    backgroundMode: 'local',
    backgroundEnabled: false,
    backgroundInterval: 12,
    wallpaperFolder: '主页素材/背景',
    wallpaperShuffle: false,
    openOnStartup: false,
    focusSearchOnOpen: false,
    showClock: false,
    reduceMotion: true,
    activityView: 'calendar',
    openingStage: 1,
  });
});

test('opening stage defaults to the cover and accepts only scenes one through three', () => {
  assert.equal(DEFAULT_SETTINGS.openingStage, 0);
  assert.equal(sanitizeSettings({}).openingStage, 0);
  assert.equal(sanitizeSettings({ openingStage: 0 }).openingStage, 0);
  assert.equal(sanitizeSettings({ openingStage: 1 }).openingStage, 1);
  assert.equal(sanitizeSettings({ openingStage: 2 }).openingStage, 2);
  for (const invalid of [-1, 3, 1.5, '2', null, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(sanitizeSettings({ openingStage: invalid }).openingStage, 0, String(invalid));
  }
});

test('background can be disabled, and missing or malformed values default to enabled', () => {
  assert.equal(sanitizeSettings({}).backgroundEnabled, true);
  assert.equal(sanitizeSettings({ backgroundEnabled: 'off' }).backgroundEnabled, true);
  assert.equal(sanitizeSettings({ backgroundEnabled: false }).backgroundEnabled, false);
  assert.equal(sanitizeSettings({ backgroundEnabled: true }).backgroundEnabled, true);
});

test('activity view defaults to heatmap and accepts only the two supported presentations', () => {
  assert.equal(DEFAULT_SETTINGS.activityView, 'heatmap');
  assert.equal(sanitizeSettings({}).activityView, 'heatmap');
  assert.equal(sanitizeSettings({ activityView: 'calendar' }).activityView, 'calendar');
  assert.equal(sanitizeSettings({ activityView: 'heatmap' }).activityView, 'heatmap');
  assert.equal(sanitizeSettings({ activityView: 'grid' }).activityView, 'heatmap');
});

test('clampInterval stays between five and six hundred seconds', () => {
  assert.equal(clampInterval(-50), 5);
  assert.equal(clampInterval(0), 5);
  assert.equal(clampInterval(5), 5);
  assert.equal(clampInterval(24.4), 24);
  assert.equal(clampInterval(99999), 600);
  assert.equal(clampInterval('Infinity'), DEFAULT_SETTINGS.backgroundInterval);
  assert.equal(clampInterval(undefined), DEFAULT_SETTINGS.backgroundInterval);
});

test('image extensions are recognized without case or query-string sensitivity', () => {
  for (const path of ['a.png', 'b.JPG', 'c.WebP', 'd.gif', 'e.svg', 'f.avif', 'g.bmp', 'h.jpeg']) {
    assert.equal(isImagePath(path), true, path);
  }
  assert.equal(isImagePath('note.md'), false);
  assert.equal(isImagePath('archive.tar.gz'), false);
  assert.equal(isImagePath('image.png/'), false);
  assert.equal(isImagePath('image.png?raw=true'), true);
});

test('pickWallpaperPaths filters extensions, hidden folders, folder scope, and exclusions', () => {
  const files = [
    { path: '主页素材/库图.svg', extension: 'svg' },
    { path: '主页素材/背景/晨雾.png', extension: 'png' },
    { path: '主页素材/背景/夜色.JPG', extension: 'JPG' },
    { path: '主页素材/背景/说明.md', extension: 'md' },
    { path: '主页素材/背景/嵌套/海.webp', extension: 'webp' },
    { path: '首页图片.png', extension: 'png' },
    { path: '.obsidian/plugins/vault-homepage/assets/default-vault-mark.svg', extension: 'svg' },
    { path: '主页素材/背景/.隐藏/secret.png', extension: 'png' },
  ];

  assert.deepEqual(
    pickWallpaperPaths(files, '主页素材/背景').map((file) => file.path),
    [
      '主页素材/背景/晨雾.png',
      '主页素材/背景/夜色.JPG',
      '主页素材/背景/嵌套/海.webp',
    ],
  );

  assert.deepEqual(
    pickWallpaperPaths(files, '').map((file) => file.path),
    [
      '主页素材/库图.svg',
      '主页素材/背景/晨雾.png',
      '主页素材/背景/夜色.JPG',
      '主页素材/背景/嵌套/海.webp',
      '首页图片.png',
    ],
  );

  assert.deepEqual(
    pickWallpaperPaths(files, '主页素材').map((file) => file.path),
    [
      '主页素材/库图.svg',
      '主页素材/背景/晨雾.png',
      '主页素材/背景/夜色.JPG',
      '主页素材/背景/嵌套/海.webp',
    ],
  );

  assert.deepEqual(
    pickWallpaperPaths(files, '主页素材/背景/夜色.JPG').map((file) => file.path),
    ['主页素材/背景/夜色.JPG'],
  );

  assert.deepEqual(
    pickWallpaperPaths(files, '', ['主页素材/库图.svg', '/首页图片.png']).map((file) => file.path),
    [
      '主页素材/背景/晨雾.png',
      '主页素材/背景/夜色.JPG',
      '主页素材/背景/嵌套/海.webp',
    ],
  );
});

test('shuffleCopy returns a permutation without mutating its input', () => {
  const source = ['a', 'b', 'c', 'd'];
  const values = [0.9, 0.1, 0.5, 0.3];
  let cursor = 0;
  const shuffled = shuffleCopy(source, () => values[cursor++ % values.length] ?? 0);
  assert.deepEqual(source, ['a', 'b', 'c', 'd']);
  assert.deepEqual([...shuffled].sort(), ['a', 'b', 'c', 'd']);
  assert.notDeepEqual(shuffled, source);
});
