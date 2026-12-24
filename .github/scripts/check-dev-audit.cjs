/**
 * Temporary, fail-closed exception for the exact v1.1.9 development dependency
 * tree. Runtime audit remains a separate mandatory zero-finding check.
 * Remove this exception after #18 is resolved; never refresh it automatically.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const severity = ['info', 'low', 'moderate', 'high', 'critical'];
function lockHash(lock) {
  const clean = structuredClone(lock);
  delete clean.version;
  delete clean.packages[''].version;
  return crypto.createHash('sha256').update(JSON.stringify(clean)).digest('hex');
}
function advisoryKey(value) {
  if (typeof value === 'string') return 'dependency:' + value;
  if (!value || !Number.isInteger(value.source) || !severity.includes(value.severity) || typeof value.range !== 'string') {
    throw new Error('Unrecognized npm advisory');
  }
  return 'advisory:' + value.source + ':' + value.severity + ':' + value.range;
}
function verify(report, baseline, lock) {
  if (report.auditReportVersion !== 2 || report.error || !report.vulnerabilities ||
      !report.metadata?.vulnerabilities || typeof report.metadata.vulnerabilities.total !== 'number') {
    throw new Error('Incomplete or failed npm audit');
  }
  const findings = Object.entries(report.vulnerabilities);
  if (findings.length !== report.metadata.vulnerabilities.total) throw new Error('Inconsistent npm audit report');
  if (findings.length === 0) return 0;
  if (lockHash(lock) !== baseline.lockSha256) throw new Error('Dependency tree differs from reviewed v1.1.9 baseline');
  for (const [name, finding] of findings) {
    const known = baseline.known[name];
    if (!known || !severity.includes(finding.severity) ||
        severity.indexOf(finding.severity) > severity.indexOf(known.severity) ||
        !Array.isArray(finding.via) || !Array.isArray(finding.nodes) ||
        finding.nodes.some(node => !known.nodes.includes(node)) ||
        finding.via.some(v => !known.via.includes(advisoryKey(v)))) {
      throw new Error('New or changed development vulnerability: ' + name);
    }
  }
  return findings.length;
}
if (require.main === module) {
  const baseline = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../audit-dev-baseline.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync('package-lock.json','utf8'));
  const result = spawnSync('npm', ['audit', '--json'], { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.error || ![0, 1].includes(result.status)) throw new Error('npm audit failed to run');
  const count = verify(JSON.parse(result.stdout), baseline, lock);
  if (count) console.warn('::warning::' + count + ' known v1.1.9 dev findings deferred to issue #18; no new findings permitted.');
  else console.log('Full npm audit clean.');
}
module.exports = { verify, lockHash };
