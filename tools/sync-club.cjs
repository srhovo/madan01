'use strict';
// 单文件可离线运行。Club 功能在首屏读本机资料，网络仅在需要时异步启动。
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname,'..');
const file = path.join(root,'index.source.html');
const source = fs.readFileSync(file,'utf8');
let out = source;
for(const name of ['club.css','contract.js','validate.js','discounts.js','subscriptions.js']) {
  const [start,end] = ['BEGIN','END'].map(word=>'/* '+word+' src/club/'+name+' */');
  const a=out.indexOf(start),b=out.indexOf(end);
  if (a<0 || b<a || a!==out.lastIndexOf(start) || b!==out.lastIndexOf(end)) throw Error('标记异常 '+name);
  out=out.slice(0,a+start.length)+'\n'+fs.readFileSync(path.join(root,'src/club',name),'utf8').trimEnd()+'\n'+out.slice(b);
}
if (process.argv.includes('--check')) {
  if(out!==source) throw Error('Club 内联副本过期，请运行 node tools/sync-club.cjs');
} else if(out!==source) fs.writeFileSync(file,out);
console.log('Club 维护源与内联副本一致');
