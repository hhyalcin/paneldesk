import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BubbleFeed } from '../src/main/bubble.ts';
import { buildArgs } from '../src/main/launch.ts';
import { describe } from '../src/main/status.ts';
import { setLocale } from '../src/renderer/i18n.ts';

setLocale('en-US');

test('İngilizce: durum, izin balonu ve ikili yönergesi', () => {
  assert.equal(describe({ status: 'waiting', state: null, waitingFor: 'permission prompt' }).text, 'asking permission');
  const feed = new BubbleFeed();
  feed.accept({ hook_event_name: 'PermissionRequest', tool_name: 'Read', tool_input: { file_path: '/a/b.txt' } }, 0);
  assert.equal(feed.bubble?.text, 'Permission needed: read b.txt');
  const id = '05148fc9-325d-4695-8962-d352b2ae960b';
  const args = buildArgs({ key: id, sessionId: id, cwd: '/p', name: null, lastOpened: 1, pairId: id, role: 'idea', model: null, color: null, accessory: null }, 'p', false);
  assert.equal(args[args.indexOf('--name') + 1], 'p-idea-05148f');
  assert.match(args[args.indexOf('--append-system-prompt') + 1]!, /"Idea" side.*"p-build-05148f"/);
});
