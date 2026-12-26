const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compact}=require('./community_snapshot.js');
const community=require('../assets/community.js');

test('community fallback retains display fields but omits raw commands and unrelated issues',()=>{
 const post={number:814,user:{login:'sample'},comments:4,
   ...community.submission({type:'run',config:'new',name:'Model',project:'sglang',route:'test',count:8,chip:'A3',
     version:'CANN',command:'omitted',result:'100 tokens/s',notes:'omitted',repository:'https://github.com/example/bench'})};
 assert.deepEqual(community.report(compact(post)),community.report(post));
 assert(!JSON.stringify(compact(post)).includes('omitted'));
 assert.equal(compact({...post,title:'plain'}),undefined);
 assert.equal(compact({...post,pull_request:{}}),undefined);
});
test('GitHub confirmation matches a specific post even when two drafts share a title',()=>{
 const {title,body}=community.submission({type:'question',project:'sglang',title:'Test',description:'My question'});
 const a=community.draftLink(title,body), b=community.draftLink(title,body);
 const url=new URL(a.link);
 assert.equal(url.origin+url.pathname,'https://github.com/vogtsw/ascend-atlas/issues/new');
 assert.equal(url.searchParams.get('title'),title);
 const item={title,body:url.searchParams.get('body').replaceAll('\n','\r\n'),user:{login:'sample'},number:41};
 assert.notEqual(community.parsePost(item).receipt,b.receipt);
 assert.equal(compact(item).receipt,a.receipt);
 assert.equal(community.task(compact(item)).task.accept,'My question');
 const long=community.draftLink(title,body+'文'.repeat(1000));
 assert(long.long);
 assert(!new URL(long.link).searchParams.has('body'));
 assert.equal(community.parsePost({body:long.text}).receipt,long.receipt);
});
