import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

// 실행 경로는 신뢰하는 형제 체크아웃으로 고정한다. 입력 JSON의 명령은 실행하지 않는다.
const programs = {
  'master-agent': 'apps/cli/main.mjs',
  'project-template-framework': 'cli.cjs',
  'agent-knowledge': 'dist/src/cli/main.js',
  'agent-planning': 'dist/src/cli.js',
  'agent-review': 'dist/src/cli.js',
};
const workspace = resolve(import.meta.dirname, '../../..');
const has = (list, item) => Array.isArray(list) && list.includes(item);

export function incompatible(name, caps) {
  const schema = name === 'project-template-framework' ? 'project-docs' : name;
  if (caps?.schema !== schema + '.capabilities' || caps.schemaVersion !== 1) return ['capabilities.v1'];
  const missing = [];
  const need = (label, list, v) => {
    if (!has(list, v)) missing.push(label + '.v' + v);
  };
  if (name === 'agent-knowledge' || name === 'project-template-framework') {
    const versions = name === 'agent-knowledge'
      ? { search: 2, get: 2, status: 2, verify: 1, lease: 1 } : { consumers: 1 };
    for (const [key, v] of Object.entries(versions)) need(key, caps.commands?.[key]?.responseVersions, v);
    if (name === 'agent-knowledge' && (caps.ok !== true || caps.status !== 'ok' ||
        !/^[0-9a-f]{64}$/.test(caps.profiles?.master?.configHash ?? '') ||
        !Number.isInteger(caps.index?.v2RequiresSchemaVersion))) missing.push('master.profile');
    return missing;
  }
  for (const key of ['requestVersions', 'resultVersions', 'acceptanceVersions']) need(key, caps[key], 2);
  need('execution.request', caps.execution?.requestVersions, 2);
  if (caps.deliveryStateVersion !== 1) missing.push('delivery.v1');
  if (caps.integrations?.codeAgent !== true) missing.push('integrations.codeAgent');
  const planning = name === 'agent-planning';
  if (planning) {
    need('planning.trace', caps.planning?.traceVersions, 1);
    need('planning.draft', caps.planning?.draftVersions, 2);
    if (caps.codeAgent?.externalCritic !== true) missing.push('externalCritic');
  } else {
    for (const scope of ['plan-review', 'implementation-review']) {
      if (!has(caps.codeAgentScopes, scope)) missing.push(scope);
    }
    need('review.execution', caps.review?.executionVersions, 2);
  }
  for (const command of ['execute', 'prepare-dispatch', 'validate-result',
    ...(planning ? ['verify-draft', 'prepare-publication-acceptance'] : ['prepare-execution-acceptance'])]) {
    if (!has(caps.commands, command)) missing.push(command);
  }
  return missing;
}

function manifest(dir) {
  try { return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); }
  catch { return null; }
}

function installed(root, dependency, version) {
  const dir = join(root, 'node_modules', dependency);
  const pkg = manifest(dir);
  if (!pkg || typeof version !== 'string') return false;
  if (!version.startsWith('file:')) return pkg.name === dependency && pkg.version === version;
  const source = resolve(root, version.slice(5));
  try { return realpathSync(dir) === realpathSync(source) && pkg.version === manifest(source)?.version; }
  catch { return false; }
}

function diagnose(name, root) {
  const fail = (code, action, missing = []) => ({ name, status: 'FAIL', code, action, missing });
  if (name === 'orca-orchestration-template') {
    const script = join(root, 'tools/build_docs.py');
    if (!existsSync(script)) return fail('checkout', 'Orca 안내서와 생성 도구를 확인하세요.');
    const run = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-X', 'utf8', '-B', script, '--check'],
      { cwd: root, windowsHide: true, timeout: 10000, encoding: 'utf8' });
    if (run.error) return fail('python', 'Python 3.10 이상과 실행 권한을 확인하세요.');
    return run.status === 0 ? { name, status: 'PASS', check: 'guide', externalService: 'NOT_RUN' }
      : fail('guide', 'Orca 저장소에서 tools/build_docs.py --check 결과를 확인하세요.');
  }
  const pkg = manifest(root);
  if (pkg?.name !== name || !pkg.dependencies) return fail('checkout', '저장소와 package.json을 확인하세요.');
  const [major, minor] = process.versions.node.split('.').map(Number);
  const compatible = pkg.engines?.node === '>=24' ? major >= 24 :
    pkg.engines?.node === '>=24.19.0 <25' && major === 24 && minor >= 19;
  if (!compatible || process.versions.node.includes('-')) return fail('node-version', '지원 Node.js 범위를 확인하세요.');
  const absent = Object.entries(pkg.dependencies).filter(([dep, v]) => !installed(root, dep, v)).map(([dep]) => dep);
  if (absent.length) return fail('dependency', '설치 안내대로 의존성과 연결을 복원하세요.', absent);
  const cli = join(root, programs[name]);
  if (!existsSync(cli)) return fail('build', '실행 파일이 없습니다. 소스와 빌드 결과를 확인하세요.');
  const pass = { name, status: 'PASS', version: pkg.version };
  if (name === 'master-agent') return { ...pass, check: 'installation' };
  if (name === 'agent-planning' || name === 'agent-review') {
    const files = ['dist/src/index.js', 'node_modules/@code-agent/worker-contracts/dist/src/index.js',
      'node_modules/@code-agent/worker-contracts/dist/src/artifacts.js', 'node_modules/@code-agent/worker-runtime/dist/src/index.js'];
    if (files.some(file => !existsSync(join(root, file)))) return fail('build', '공통 패키지와 워커 빌드를 순서대로 확인하세요.');
  }
  const run = spawnSync(process.execPath, [cli, 'capabilities'], {
    cwd: root, windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024, encoding: 'utf8',
  });
  let caps;
  try { if (run.status === 0) caps = JSON.parse(run.stdout); } catch { /* 경로와 원문을 출력하지 않는다. */ }
  if (!caps) return fail('capabilities', 'capabilities 실행과 JSON 응답을 확인하세요.');
  const missing = incompatible(name, caps);
  return missing.length ? fail('contract-mismatch', '누락된 버전·명령을 지원하는 빌드를 사용하세요.', missing)
    : { ...pass, check: 'capabilities' };
}

export function doctor(names = [], base = workspace) {
  const selected = names.length ? [...new Set(names)] : Object.keys(programs);
  if (selected.some(name => name !== 'orca-orchestration-template' && !Object.hasOwn(programs, name))) throw new Error('usage');
  const checks = selected.map(name => diagnose(name, join(base, name)));
  return { schema: 'master-agent.integration-doctor', schemaVersion: 1, node: process.versions.node,
    status: checks.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', checks };
}
