const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

// Exercise the offline first render of each route, before GitHub responds.
test('navigation replaces task cards with PRs and papers even when no live feed is available',()=>{
  const elements=new Map();
  const select=key=>{
    if(!elements.has(key))elements.set(key,{replaceChildren(){}});
    return elements.get(key);
  };
  const location={hash:'#tasks'};
  const listeners={};
  const window={ATLAS:require('../data/atlas.json'),scrollTo(){},
    addEventListener(key,fn){listeners[key]=fn}};
  const document={body:{dataset:{}},querySelector:select,querySelectorAll:()=>[],addEventListener(){}};
  const pending=()=>new Promise(()=>{});
  runInNewContext(readFileSync(require.resolve('../assets/site.js'),'utf8'),{
    window,document,location,URLSearchParams,URL,community:{issues:pending,progress:pending}
  });
  const content=()=>select('#content').innerHTML;
  const navigate=hash=>{location.hash=hash;listeners.hashchange()};
  assert.match(content(),/data-claims=/);
  navigate('#people');
  assert.match(content(),/class="pr"/);
  assert.doesNotMatch(content(),/class="card task"/);
  assert.doesNotMatch(select('#activity').innerHTML,/data-task=/);
  navigate('#papers');
  assert.match(content(),/class="paper"/);
  assert.doesNotMatch(content(),/class="pr"/);
  navigate('#models');
  assert.match(content(),/class="modelGroup"/);
  navigate('#tasks?tab=上游%20Issue');
  assert.match(content(),/\/issues\/\d+/);
  assert.doesNotMatch(content(),/data-claims=/);
});
