'use strict';
// SQLite 与 D1 使用同一建库脚本和参数化语句。全程为内存数据库，无生产账户和邮件。
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
function database(){
  const db=new DatabaseSync(':memory:');
  db.exec(fs.readFileSync('club-service/schema.sql','utf8'));
  const binding={
    prepare(sql){
      const st=db.prepare(sql);
      let args=[];
      return {
        bind(...values){args=values;return this;},
        async first(){return st.get(...args)||null;},
        async run(){return {meta:{changes:st.run(...args).changes}};},
        async all(){return {results:st.all(...args)};}
      };
    }
  };
  return {db,binding};
}
module.exports={database};
