import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDataDirectory } from '../src/data-dir.js';

const WINDOWS_HOME = 'C:\\Users\\ada';

test('each platform has its own default folder', () => {
  assert.equal(
    resolveDataDirectory('win32', { LOCALAPPDATA: 'D:\\Local' }, WINDOWS_HOME),
    'D:\\Local\\OrbiGuild',
  );
  assert.equal(resolveDataDirectory('darwin', {}, '/Users/ada'), '/Users/ada/Library/Application Support/OrbiGuild');
  assert.equal(resolveDataDirectory('linux', { XDG_DATA_HOME: '/data' }, '/home/ada'), '/data/orbiguild');
  assert.equal(resolveDataDirectory('linux', {}, '/home/ada'), '/home/ada/.local/share/orbiguild');
});

test('an unusable system variable falls back to the home folder', () => {
  for (const value of [undefined, '', 'relative']) {
    assert.equal(resolveDataDirectory('win32', { LOCALAPPDATA: value }, WINDOWS_HOME), `${WINDOWS_HOME}\\AppData\\Local\\OrbiGuild`);
    assert.equal(resolveDataDirectory('linux', { XDG_DATA_HOME: value }, '/home/ada'), '/home/ada/.local/share/orbiguild');
  }
});

test('an absolute override wins on every platform', () => {
  assert.equal(resolveDataDirectory('win32', { ORBIGUILD_DATA_DIR: 'E:\\guild', LOCALAPPDATA: 'D:\\Local' }, WINDOWS_HOME), 'E:\\guild');
  for (const platform of ['darwin', 'linux'] as const) {
    assert.equal(resolveDataDirectory(platform, { ORBIGUILD_DATA_DIR: '/srv/guild', XDG_DATA_HOME: '/data' }, '/home/ada'), '/srv/guild');
  }
});

test('a relative or empty override is refused', () => {
  for (const value of ['', 'guild', './guild', '../guild', '~/guild']) {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      assert.throws(() => resolveDataDirectory(platform, { ORBIGUILD_DATA_DIR: value }, '/home/ada'), /ORBIGUILD_DATA_DIR/);
    }
  }
  assert.throws(() => resolveDataDirectory('win32', { ORBIGUILD_DATA_DIR: 'C:guild' }, WINDOWS_HOME), /ORBIGUILD_DATA_DIR/);
});
