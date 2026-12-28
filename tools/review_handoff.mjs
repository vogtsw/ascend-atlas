// Maintainer-only import from an explicitly selected PUBLIC Atlas issue.
// No credentials or reads for any other repository.
import {readFile,writeFile} from 'node:fs/promises';
import {parseHandoff} from '../mcp/handoff.mjs';

const {NUMBER,ACTION,GITHUB_ACTOR,GITHUB_REPOSITORY,GITHUB_TOKEN,GITHUB_REF}=process.env;
if(GITHUB_ACTOR!=='vogtsw'||GITHUB_REPOSITORY!=='vogtsw/ascend-atlas'||GITHUB_REF!=='refs/heads/main'||
   !/^[1-9]\d{0,11}$/.test(NUMBER)||!['收录','撤下'].includes(ACTION))throw Error('Owner approval required');
const file='data/handoffs.json';
const data=JSON.parse(await readFile(file,'utf8'));
const id='h-'+NUMBER;
const remaining=data.records.filter(r=>r.id!==id);
if(ACTION==='收录'){
  const res=await fetch('https://api.github.com/repos/vogtsw/ascend-atlas/issues/'+NUMBER,{
    headers:{Authorization:'Bearer '+GITHUB_TOKEN},redirect:'error',signal:AbortSignal.timeout(10000)
  });
  if(!res.ok)throw Error('Cannot read public issue');
  const post=await res.json();
  if(post.number!==Number(NUMBER)||post.updated_at!==process.env.REVIEWED_AT)throw Error('Review latest Issue and confirm its exact updated_at timestamp');
  const row=parseHandoff(post,remaining);
  if(remaining.some(r=>r.parent===id&&r.issue!==row.issue))throw Error('已有后续交接，不可更改问题链接');
  const seen=new Set([id]);
  for(let p=row.parent;p;p=remaining.find(r=>r.id===p)?.parent){
    if(seen.has(p))throw Error('交接链存在循环');
    seen.add(p);
  }
  remaining.unshift(row);
}
data.records=remaining;
await writeFile(file,JSON.stringify(data,null,2)+'\n');
