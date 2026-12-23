import { readFileSync } from 'node:fs';
import { doctor } from '../packages/integration/doctor.mjs';

const [command, ...args] = process.argv.slice(2);
function output(report, exitCode) {
  console.log(JSON.stringify(report));
  process.exitCode = exitCode;
}
function error(code) {
  output({ status: 'FAIL', code }, 2);
}

async function main() {
  if (command === 'doctor') {
    const report = doctor(args);
    return output(report, report.status === 'PASS' ? 0 : 1);
  }
  if (command !== 'trace' || ![1, 2].includes(args.length)) return error('usage');
  let input;
  try { input = JSON.parse(readFileSync(args[0], 'utf8').replace(/^\uFEFF/, '')); }
  catch { return error('input-unreadable'); }
  let integration;
  try { integration = await import('../packages/integration/trace.mjs'); }
  catch { return error('worker-build-missing'); }
  try {
    const report = integration.traceRequests(input, args[1]);
    output(report, report.status === 'UNCHANGED' ? 0 : 1);
  } catch (e) {
    error(e instanceof integration.TraceError ? e.message : 'input-invalid');
  }
}

main().catch(e => error(e?.message === 'usage' ? 'usage' : 'diagnosis-failed'));
