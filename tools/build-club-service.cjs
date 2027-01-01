'use strict';
// 只从维护源提取引擎。预览站与有权限的管理站共用 UI，构建时分离网络实现。
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),esbuild=require('esbuild');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
function section(source,left,right){
 const start=source.indexOf(left),end=source.indexOf(right,start+left.length);
 if(start<0||end<=start||source.indexOf(left,start+left.length)!==-1)throw Error('维护源标记异常 '+left);
 return source.slice(start,end);
}
function shared(){
 const page=read('index.source.html');
 return [
   section(page,' const AppTextUtils = Object.freeze({',' const PRICE_LIBRARY_SCHEMA_VERSION'),
   section(page,'class PriceRuleEngine {','class SurchargeRuleEngine {'),
   read('src/club/contract.js'), read('src/club/validate.js')
 ].join('\n');
}
function reader(){
 const dp=read('src/chunks/dataPortability.js');
 const page=read('index.source.html');
 const integrity=section(dp,' canonicalStringify(value) {',' buildModuleVersions(modules)');
 const discount=section(page,' static parseDiscountInput(discount) {',' static getDiscountText(discount)');
 const settle=section(page,' normalizeSettleType(raw) {',' normalizeEntry(item) {');
 return 'class BackupReader {\n'+integrity+'\n'+settle+'\n'+discount+'\n}\n'+read('src/club/reader.js');
}
function page(preview) {
 const code=[shared(),reader(),read(preview?'src/club/demo.js':'src/club/remote.js'),read('src/club/admin.js')].join('\n');
 const js=esbuild.transformSync(code,{minify:true,charset:'utf8',target:'es2020',legalComments:'none',format:'iife'}).code.replace(/<\/script/gi,'<\\/script');
 const css=read('src/club/admin.css');
 const markup=read('src/club/admin.html').replace('/* STYLES */',()=>css).replace('/* SCRIPT */',()=>js);
 const hash=text=>"'sha256-"+crypto.createHash('sha256').update(text).digest('base64')+"'";
 const policy="default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; style-src "+hash(css)+"; script-src "+hash(js);
 return {markup,policy};
}
function service(onlyLogic=false){
 const {markup,policy}=onlyLogic?{markup:'',policy:''}:page(false);
 const constants='const ADMIN_PAGE='+JSON.stringify(markup)+', ADMIN_POLICY='+JSON.stringify(policy)+';\n';
 const denied=onlyLogic?'':read('src/club/denied.html').replace('/* STYLES */',()=>read('src/club/admin.css'));
 const errorPage='const DENIED_PAGE='+JSON.stringify(denied)+';\n';
 const contents=shared()+'\n'+read('club-service/operations.mjs')+(onlyLogic?'':'\n'+constants+errorPage+read('club-service/worker.mjs'));
 return esbuild.buildSync({stdin:{contents,resolveDir:root,loader:'js'},bundle:true,format:'esm',platform:'browser',target:'es2022',
   charset:'utf8',write:false,legalComments:'inline',minify:false}).outputFiles[0].text;
}
async function logic(){
 return import('data:text/javascript;base64,'+Buffer.from(service(true)).toString('base64'));
}
module.exports={shared,reader,page,service,logic};
if(require.main===module){
 const file=path.join(root,'club-admin','index.html');
 const {markup}=page(true);
 const admin=service();
 if(process.argv.includes('--check')){
   if(fs.readFileSync(file,'utf8')!==markup)throw Error('验收后台副本已过期');
 }else{
   fs.mkdirSync(path.dirname(file),{recursive:true});
   fs.writeFileSync(file,markup);
 }
 if(process.argv.includes('--worker')){
   const dir=path.join(root,'.club-build');
   fs.mkdirSync(dir,{recursive:true});
   fs.writeFileSync(path.join(dir,'admin.mjs'),admin);
   fs.copyFileSync(path.join(root,'club-service','public.mjs'),path.join(dir,'public.mjs'));
 }
 console.log('Club 预览页和受保护的后台分别构建完成',Buffer.byteLength(markup),Buffer.byteLength(admin));
}
