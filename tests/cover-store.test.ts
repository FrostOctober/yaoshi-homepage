import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPluginAssetReference,
  makePluginAssetReference,
  parsePluginAssetReference,
} from '../src/cover-store';

test('plugin cover references round-trip a normalized assets path', () => {
  const reference = makePluginAssetReference('\\assets\\vault-cover-123.png');
  assert.equal(reference, 'plugin:assets/vault-cover-123.png');
  assert.equal(parsePluginAssetReference(reference), 'assets/vault-cover-123.png');
  assert.equal(isPluginAssetReference(reference), true);
});

test('vault paths, remote URLs, and empty values are not plugin references', () => {
  for (const value of ['', '主页素材/库图.svg', 'https://example.com/cover.png', 'file:///cover.png']) {
    assert.equal(parsePluginAssetReference(value), null);
    assert.equal(isPluginAssetReference(value), false);
  }
});

test('plugin references cannot escape assets or point at non-images', () => {
  for (const value of [
    'plugin:assets/../data.json',
    'plugin:assets/sub/../../data.json',
    'plugin:/assets/cover.png',
    'plugin:assets//cover.png',
    'plugin:other/cover.png',
    'plugin:assets/notes.md',
    'plugin:assets/cover.png?x=1',
    'plugin:assets/cover.svg#fragment',
    'plugin:assets/cover.png\0.txt',
  ]) {
    assert.equal(parsePluginAssetReference(value), null, value);
  }
});

test('supported image extensions are accepted case-insensitively', () => {
  assert.equal(
    parsePluginAssetReference('plugin:assets/vault-cover-1.AVIF'),
    'assets/vault-cover-1.AVIF',
  );
  assert.equal(
    parsePluginAssetReference('plugin:assets/vault-cover-1.webp'),
    'assets/vault-cover-1.webp',
  );
});
