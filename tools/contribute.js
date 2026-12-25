#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const {submission}=require('../assets/community.js');

try {
  const [file, flag, ...rest]=process.argv.slice(2);
  if(!file || (flag && flag!=='--publish') || rest.length)
    throw Error('node tools/contribute.js <file.json | -> [--publish]');
  const input=JSON.parse(fs.readFileSync(file==='-'?0:file,'utf8').replace(/^\uFEFF/,''));
  const draft=submission(input);
  if(flag==='--publish'){
    const result=spawnSync('gh',['api','repos/vogtsw/ascend-atlas/issues','--method','POST','--input','-','--jq','.html_url'],
      {input:JSON.stringify(draft),encoding:'utf8'});
    if(result.error)throw Error('请先安装 GitHub CLI 并执行 gh auth login');
    if(result.status!==0)throw Error(result.stderr);
    console.log(result.stdout.trim());
  }else{
    console.log(JSON.stringify({...draft,url:'https://github.com/vogtsw/ascend-atlas/issues/new?'+new URLSearchParams(draft)},null,2));
  }
}catch(error){
  console.error(error.message);
  process.exitCode=1;
}
