import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { startDashboard } from '../packages/dashboard/server.mjs';
import { restart } from '../tests/recovery-restart-fixture.mjs';
import { openBrowser } from './browser.mjs';

test('복구 대조 대상과 이미 완료한 프로젝트를 같은 화면에서 구분한다', async t => {
  const { root, body } = await restart(t, 'applied');
  const app = await startDashboard({ dbPath: join(root, 'state.db'), port: 0, observe: false });
  try {
    const artifacts = join(root, 'browser');
    mkdirSync(artifacts);
    const browser = await openBrowser(app.url, artifacts);
    try {
      const { evaluate, waitFor } = browser;
      await waitFor("document.querySelector('#missions summary') !== null");
      await evaluate("document.querySelector('#missions summary').click()");
      const rows = await evaluate("Array.from(document.querySelectorAll('#missions tbody tr'), row => row.innerText)");
      const held = rows.find(row => row.includes('edit-one'));
      const done = rows.find(row => row.includes('edit-two'));
      assert.match(held, /reconcile-recovery/);
      assert.match(held, /복구 답변 · reviewing/);
      assert.ok(held.includes(body.commandId));
      assert.match(done, /완료/);
      assert.doesNotMatch(done, /reconcile-recovery|복구 답변/);
      assert.deepEqual(browser.errors, []);
    } finally { await browser.close(); }
  } finally { await app.close(); }
});
