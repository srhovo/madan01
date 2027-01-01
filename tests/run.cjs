'use strict';
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('index.source.html','utf8');
const generated=fs.readFileSync('index.html','utf8');
const {version} = require('../package.json');
const lock = require('../package-lock.json');
assert.match(version,/^\d+\.\d+\.\d+-(?:test\.\d+|beta(?:\.\d+)?)$/);
assert.equal(lock.version,version);
assert.equal(lock.packages[''].version,version);
assert.ok(html.includes(`const APP_VERSION = '${version}';`));
assert.ok(html.includes(`<title>码单器 · ${version}</title>`));
assert.ok(html.includes(`版本 ${version} · 本机独立保存`));
if(version.includes('-beta')) assert.ok(html.includes('码单器<small>beta</small>'));
assert.ok(html.includes("this.prefix = 'pw_madan01_';"));
assert.doesNotMatch(generated,/pw_ultimate_|update-checker\.js|analytics\.js|<script\b[^>]*\bsrc=/i);
assert.ok(!fs.existsSync('version.json'));
const scripts=['settlement-build.js','gift-combo.js','gift-fill-ui.js','price-alias.js','price-alias-ui.js',
 'rule-id-stability.js','star-ranges.cjs','history-refill.js','history-sync.cjs','multi-library.js','season-pair-switch.js',
 'amount-property.js','percent-card.js','wechat-jump.cjs','preview-boundaries.js','name-review.cjs',
 'duration.cjs','workload-check.cjs','workload-import.cjs','backup-roundtrip.cjs','nickname-storage.cjs','name-pure-regression.cjs',
 'pinyin.cjs','startup-state.cjs','xss-import.js','price-index-diff.cjs','_anchors.js','club-demo.cjs'];
const checks=[['tools/build-club-service.cjs','--check'],['tools/sync-club.cjs','--check'],['tools/build-page.cjs','--check'],['tests/build-page.cjs'],['tools/sync-pinyin.js','--check'],['tools/build-inline-chunks.js','--check'],['tools/sync-settlement.js','--check'],
 [require.resolve('typescript/bin/tsc'),'-p','tests/tsconfig.json'],...scripts.map(s=>['tests/'+s])];
let failures=0;
for(const args of checks){
 const r=spawnSync(process.execPath,args,{encoding:'utf8',timeout:150000,maxBuffer:4e6});
 if(r.status!==0){
   failures++;console.error('FAIL',args[0],r.error||'',r.stdout.slice(-1000),r.stderr.slice(-700));
 }else console.log('PASS',args[0],r.stdout.trim().split('\n').at(-1)?.slice(0,105)||'');
}
if(failures)process.exitCode=1;
else console.log('PASS',checks.length,'项检查及验收环境隔离检查');
