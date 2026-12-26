const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

// Exercise the offline first render of each route, before GitHub responds.
test('navigation replaces task cards with PRs and papers even when no live feed is available',async()=>{
  const elements=new Map();
  const select=key=>{
    if(!elements.has(key))elements.set(key,{replaceChildren(){}});
    return elements.get(key);
  };
  const location={hash:'#tasks'};
  const history={replaceState(_,__,hash){location.hash=hash}};
  const listeners={};
  const window={ATLAS:require('../data/atlas.json'),scrollTo(){},
    addEventListener(key,fn){listeners[key]=fn}};
  const document={body:{dataset:{}},querySelector:select,querySelectorAll:()=>[],addEventListener(){}};
  const pending=()=>new Promise(()=>{});
  const archive=require('../data/issues.json');
  const progress=require('../data/progress.json');
  const fetch=async url=>({ok:true,json:async()=>url.endsWith('progress.json')?progress:archive});
  runInNewContext(readFileSync(require.resolve('../assets/site.js'),'utf8'),{
    window,document,location,history,URLSearchParams,URL,fetch,community:{...require('../assets/community.js'),issues:pending,progress:pending}
  });
  const content=()=>select('#content').innerHTML;
  const navigate=hash=>{location.hash=hash;listeners.hashchange()};
  assert.match(content(),/data-claims=/);
  assert.match(select('#activity').innerHTML,/data-question/);
  assert.doesNotMatch(select('#tabs').innerHTML,/Issue/);
  navigate('#people');
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(content(),/class="issueRow"/);
  assert.doesNotMatch(select('#activity').innerHTML,/data-task=|data-question/);
  const reviewed=progress.records.find(r=>r.issues?.length&&r.stage==='merged');
  navigate('#people?q=%23'+reviewed.issues[0].url.split('/').pop());
  assert.match(content(),/class="issueUpdates"/);
  assert.ok(content().includes(reviewed.url));
  assert.ok(content().includes(reviewed.issues[0].url));
  assert.ok(progress.records.every(r=>!('plan' in r||'result' in r)));
  navigate('#people?tab=关联 PR&q=%23'+reviewed.issues[0].url.split('/').pop());
  assert.match(content(),/class="chain"/);
  assert.ok(content().includes(reviewed.url));
  assert.ok(content().includes(reviewed.issues[0].url));
  assert.match(content(),/已合入/);
  // Unlinked PRs used to switch to the author list and drop the column headers.
  const plain=progress.records.find(r=>r.stage==='merged'&&!r.issues?.length);
  navigate('#people?tab=已合入&repository='+encodeURIComponent(plain.url.split('/').slice(3,5).join('/'))+'&q=%23'+plain.url.split('/').pop());
  assert.ok(content().includes(plain.url));
  assert.match(content(),/class="chain chainHead"/);
  assert.match(content(),/未关联 Issue/);
  assert.doesNotMatch(content(),/class="pr"/);
  assert.doesNotMatch(content(),/class="card task"/);
  assert.doesNotMatch(select('#activity').innerHTML,/data-task=/);
  navigate('#papers');
  assert.match(content(),/class="paper"/);
  assert.doesNotMatch(content(),/class="pr"/);
  navigate('#models');
  assert.match(content(),/class="modelGroup"/);
  navigate('#models?q=DS%204.0');
  assert.match(content(),/DeepSeek-V4-Flash/);
  assert.doesNotMatch(content(),/DeepSeek-V4\.1-Flash/);
  navigate('#models?q=DS%204.1');
  assert.match(content(),/DeepSeek-V4\.1-Flash/);
  assert.doesNotMatch(content(),/DeepSeek-V4-Flash/);
  navigate('#models?tab=优化经验&status=算子优化&q=ruifenggong');
  assert.match(content(),/class="practice"/);
  assert.doesNotMatch(content(),/<details class="modelGroup"[^>]*\sopen\b/);
  assert.match(content(),/qwen4-ascend-decode\/blob\/[a-f0-9]{40}\/README\.md/);
  assert.match(content(),/href="https:\/\/github\.com\/ruifenggong\/qwen4-ascend-decode"/);
  assert.doesNotMatch(content(),/class="config"/);
  navigate('#models?tab=优化经验&status=训练优化&q=ruifenggong');
  assert.match(content(),/没有找到匹配记录/);
  navigate('#tasks?tab=Issue&period=历史精选');
  assert.match(location.hash,/^#people/);
  assert.match(content(),/\/issues\/\d+/);
  assert.doesNotMatch(content(),/data-claims=/);
  navigate('#tasks?tab=Issue');
  assert.ok(content().includes(archive.records[0].url));
  assert.ok(select('#summary').innerHTML.includes(archive.records.length+' 条 Issue'));
  navigate('#tasks?tab=Issue&period=10%20月起新建&issueState=已关闭');
  const recent=archive.records.filter(r=>r.created>=archive.start&&r.state==='closed');
  assert.ok(select('#summary').innerHTML.includes(recent.length+' 条 Issue'));
});
