import test from 'node:test';
import assert from 'node:assert/strict';
import { BING_ARCHIVE_URL, parseBingWallpapers } from '../src/bing';

test('Bing feed URLs are https and point at the archive endpoint', () => {
  const url = new URL(BING_ARCHIVE_URL);
  assert.equal(url.protocol, 'https:');
  assert.equal(url.pathname, '/HPImageArchive.aspx');
  assert.equal(url.searchParams.get('format'), 'js');
  assert.ok(Number(url.searchParams.get('n')) >= 2);
});

test('parseBingWallpapers accepts relative and absolute image URLs and deduplicates', () => {
  const parsed = parseBingWallpapers({
    images: [
      {
        url: '/th?id=OHR.First_1920x1080.jpg&rf=LaDigue',
        title: '第一张',
        copyright: '© Photographer',
        startdate: '20261221',
      },
      {
        url: 'https://www.bing.com/th?id=OHR.First_1920x1080.jpg&rf=LaDigue',
        title: '重复',
      },
      {
        url: '//cdn.example.com/dawn.jpg',
        title: '协议相对地址',
      },
      { url: 'javascript:alert(1)', title: 'should be rejected' },
      { url: '', title: 'empty' },
      null,
      'not an object',
    ],
  });

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0]?.url, 'https://www.bing.com/th?id=OHR.First_1920x1080.jpg&rf=LaDigue');
  assert.equal(parsed[0]?.title, '第一张');
  assert.equal(parsed[0]?.copyright, '© Photographer');
  assert.equal(parsed[0]?.date, '20261221');
  assert.equal(parsed[1]?.url, 'https://cdn.example.com/dawn.jpg');
  assert.equal(parsed[1]?.copyright, '');
});

test('parseBingWallpapers returns an empty list for malformed feeds', () => {
  assert.deepEqual(parseBingWallpapers(null), []);
  assert.deepEqual(parseBingWallpapers({}), []);
  assert.deepEqual(parseBingWallpapers({ images: 'nope' }), []);
  assert.deepEqual(parseBingWallpapers([]), []);
});
