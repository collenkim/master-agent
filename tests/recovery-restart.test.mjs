import test from 'node:test';
import { restart } from './recovery-restart-fixture.mjs';

for (const stop of ['queued', 'inspected', 'applied', 'returned']) {
  test('복구 답변 프로세스 중단 후 단일 적용 · ' + stop, async t => { await restart(t, stop); });
}
