const test = require('node:test');
const assert = require('node:assert/strict');
const { verify, lockHash } = require('./check-dev-audit.cjs');
const lock = {version:'1.1.9', packages:{'':{version:'1.1.9'}, 'node_modules/tool':{version:'1.0.0',dev:true}}};
const advisory = {source:123, severity:'high', range:'<2'};
const known = {tool:{severity:'high',nodes:['node_modules/tool'],via:['advisory:123:high:<2']}};
const baseline = {lockSha256:lockHash(lock), known};
const report = {auditReportVersion:2,metadata:{vulnerabilities:{total:1}},vulnerabilities:{tool:{severity:'high',nodes:['node_modules/tool'],via:[advisory]}}};
test('same audited dependency graph and finding permitted only for documented baseline',()=>{
  const updated=structuredClone(lock);updated.version='1.1.10';updated.packages[''].version='1.1.10';
  assert.equal(verify(report,baseline,updated),1);
});
test('new advisory, severity increase or dependency path rejected',()=>{
  for (const mutate of [
    r=>r.vulnerabilities.tool.via.push({source:124,severity:'high',range:'<2'}),
    r=>r.vulnerabilities.tool.severity='critical',
    r=>r.vulnerabilities.tool.nodes.push('node_modules/other/node_modules/tool')
  ]) {const r=structuredClone(report);mutate(r);assert.throws(()=>verify(r,baseline,lock));}
});
test('changed dependency graph and incomplete audit fail closed',()=>{
  const next=structuredClone(lock);next.packages['node_modules/tool'].version='1.0.1';
  assert.throws(()=>verify(report,baseline,next));
  assert.throws(()=>verify({error:{}},baseline,lock));
});
test('clean audit passes even if upgraded dependencies',()=>{
  assert.equal(verify({auditReportVersion:2,metadata:{vulnerabilities:{total:0}},vulnerabilities:{}},baseline,{}),0);
});
