import { request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync, realpathSync } from 'node:fs';
import { join, relative, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Linux Chromium에서 이 시험의 loopback 대시보드 한 곳만 읽는다.
export async function openBrowser(url, artifacts) {
  const target = new URL(url);
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port || target.username || target.password) {
    throw new Error('격리된 로컬 대시보드 주소가 필요합니다.');
  }
  const home = join(process.env.LOCALAPPDATA, 'AgentBrowserRuntime');
  const state = JSON.parse(readFileSync(join(home, 'state.json'), 'utf8'));
  const releases = realpathSync(join(home, 'releases'));
  const client = realpathSync(join(state.release, 'automation-client.cjs'));
  const rel = relative(releases, client);
  if (state.status !== 'READY' || state.owner !== 'agent-browser-runtime-v1' || isAbsolute(rel) || rel.startsWith('..')) {
    throw new Error('AgentBrowserRuntime을 사용할 수 없습니다.');
  }
  const session = await createRequire(import.meta.url)(client).open(artifacts);
  const { page, send, ev: evaluate, errors, close } = session;
  try {
    await page.route('**/*', async route => {
      const request = route.request(), to = new URL(request.url());
      if (to.origin !== target.origin || !['GET', 'POST', 'HEAD'].includes(request.method())) return route.abort();
      // 런타임의 파일 서버 외 포트는 Linux에 공개하지 않는다. 브라우저 원본 헤더와 본문을 그대로 전달한다.
      const headers = await request.allHeaders();
      try {
        const result = await new Promise((resolve, reject) => {
          const call = httpRequest(to, { method: request.method(), headers, signal: AbortSignal.timeout(30000) }, response => {
            const chunks = [];
            response.on('data', chunk => chunks.push(chunk));
            response.on('error', reject);
            response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
          });
          call.on('error', reject);
          call.end(request.postDataBuffer());
        });
        await route.fulfill(result);
      } catch (error) {
        if (!page.isClosed()) errors.push(error.message);
        await route.abort().catch(() => {});
      }
    });
    await page.goto(url);
    const waitFor = async expression => {
      for (let n = 0; n < 300; n++) { if (await evaluate(expression)) return; await delay(100); }
      throw new Error(`Chrome condition timed out: ${expression}; ${JSON.stringify(errors)}`);
    };
    return { send, evaluate, waitFor, errors, close };
  } catch (error) { await close(); throw error; }
}
