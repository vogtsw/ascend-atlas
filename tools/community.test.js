const {test}=require('node:test');
const assert=require('node:assert/strict');
const {submission,report,task,paper}=require('../assets/community.js');
const issue=input=>({...submission(input),number:987654321,user:{login:'test-user'}});

test('request source, area and progress survive the public snapshot; closure alone is not completion',()=>{
  const {compact}=require('./community_snapshot.js');
  const input={type:'task',kind:'复现需求',project:'skyrl',title:'复核',description:'重跑',
    source:'开源项目需求',area:'后训练',link:'https://github.com/example/demo/issues/7'};
  const post=issue(input);
  assert.throws(()=>issue({...input,link:''}));
  assert.throws(()=>issue({...input,kind:'社区任务'}));
  assert.equal(task(post).stage,'待认领');
  assert.equal(task(compact({...post,assignees:[{login:'sample'}]})).stage,'进行中');
  assert.equal(compact({...post,state:'closed'}),undefined);
  const done=task(compact({...post,state:'closed',labels:[{name:'已完成'}]}));
  assert.deepEqual([done.stage,done.area,done.source,done.task.kind],['已完成','后训练','开源项目需求','复现需求']);
  assert.equal(task({...post,title:'[社区任务:skyrl] legacy'}).task.kind,'待分类需求');
  const question=issue({...input,type:'question'});
  assert.equal(task(compact(question)).stage,'');
  assert.equal(compact({...question,state:'closed'}),undefined);
  assert.equal(task(compact({...question,state:'closed',labels:['已解决']})).stage,'已解决');
});

test('paper submissions normalize editions, validate dates and keep corrections separate',()=>{
  const input={type:'paper',title:'Example',date:'2025-04-01',tags:['推理','算子'],url:'https://arxiv.org/pdf/2504.99999v2.pdf'};
  const post=issue(input);
  assert.equal(paper(post).url,'https://arxiv.org/abs/2504.99999');
  assert.deepEqual(paper(post).tags,input.tags);
  assert.throws(()=>issue({...input,date:'2025-02-29'}));
  assert.throws(()=>issue({...input,tags:[]}));
  assert.equal(paper({...post,body:post.body.replace('arxiv.org','arxiv.org.invalid')}),undefined);
  const original=require('../data/atlas.json').papers[0].url;
  assert.throws(()=>issue({...input,url:original}));
  assert.equal(paper(issue({...input,original})),undefined);
});

test('an Agent report on a different chip survives GitHub line endings',()=>{
  const post=issue({type:'run',config:'vllm-061',chip:'910B',count:2,version:'test',
    repository:'https://gitcode.com/example/bench',command:'demo',result:'line 1\nline 2'});
  post.body=post.body.replaceAll('\n','\r\n');
  const row=report(post);
  assert.equal(row.hardware,'910B × 2');
  assert.equal(row.result,'line 1\nline 2');
  assert.equal(row.pending,true);
  assert.equal(report({...post,body:post.body.replace('https://gitcode.com/example/bench','javascript:foo')}),undefined);
});

test('community tasks support known and new frameworks and reject misleading links',()=>{
  const input={type:'task',kind:'优化需求',project:'sglang',title:'Report',description:'Details',link:'https://gitcode.com/example/bench/issues/1'};
  const post=issue(input);
  assert.equal(task(post).name,'SGLang');
  assert.equal(task(post).task.kind,'优化需求');
  const question=task({...issue({...input,type:'question'}),comments:4});
  assert.equal(question.task.kind,'社区提问');
  assert.equal(question.comments,4);
  assert.equal(task(post).link,input.link);
  assert.equal(task(issue({...input,project:'other',framework:'New'})).name,'New');
  assert.throws(()=>issue({...input,link:'https://github.com.example.org/a/b'}));
  assert.equal(task({...post,body:post.body.replace('gitcode.com','github.com@invalid.example')}),undefined);
  const link='https://huggingface.co/owner/model-3.5_Ascend/discussions/1';
  const hf=issue({...input,type:'question',link});
  assert.equal(task(hf).link,link);
  const ms='https://modelscope.cn/models/Qwen/Qwen4-35B-A3B/feedback/issueDetail/102446';
  for(const path of ['models','datasets','studios']){
    const url=ms.replace('/models/','/'+path+'/');
    assert.equal(task(issue({...input,type:'question',link:url})).link,url);
  }
  for(const bad of [ms.replace('.cn/','.cn.example/'),ms.replace('issueDetail','files'),ms.split('/issueDetail')[0]]){
    assert.throws(()=>issue({...input,link:bad}));
    assert.equal(task({...hf,body:hf.body.replace(link,bad)}),undefined);
  }
  for(const bad of [link.replace('.co/','.co.example/'),link.replace('discussions','resolve'),link.replace('https:','http:')]){
    assert.throws(()=>issue({...input,link:bad}));
    assert.equal(task({...hf,body:hf.body.replace(link,bad)}),undefined);
  }
});
