'use strict';
// Live data is kept in memory. Never treat a public Issue as a reviewed receipt.
const community = (() => {
  const atlas = 'vogtsw/ascend-atlas';
  const sources = {'vllm-project/vllm-ascend':'vllm', 'verl-project/verl-ascend-recipe':'verl'};
  async function get(path) {
    const res = await fetch('https://api.github.com/' + path, {
      credentials:'omit', signal:AbortSignal.timeout(10000)
    });
    if (!res.ok) throw Error('GitHub ' + res.status);
    return res.json();
  }
  function valid(item) {
    return Number.isSafeInteger(item.number) && item.number > 0 &&
      /^[a-zA-Z0-9-]+$/.test(item.user?.login || '') && item.user.type !== 'Bot';
  }
  function repository(link) {
    try {
      const u = new URL(link);
      return u.protocol === 'https:' && !u.username && !u.password &&
        !/[\s\\<>"]/.test(link) && u.pathname.split('/').filter(Boolean).length >= 2;
    } catch { return false; }
  }
  function draft(model, data) {
    const title = '[模型实测:' + model.id + '] ' + model.name + ' · ' + data.chip + ' × ' + data.count;
    const body = [
      '- 模型：' + model.name,
      '- 框架：' + find(model.project).name,
      '- 路线：' + model.route,
      '- 配置依据：' + model.url,
      '- 代码仓库：' + data.repository,
      '- 卡型：' + data.chip,
      '- 卡数：' + data.count,
      '- 版本：' + data.version,
      '', '### 复现条件与命令', data.command,
      '', '### 实测结果', data.result,
      '', '### 优化方向与证据', data.notes || '暂无'
    ].join('\n');
    return {title,body};
  }
  function report(item) {
    if (item.pull_request || !valid(item) || receipts.some(r=>r.issue===item.number)) return;
    const config = /^\[模型实测:([a-z0-9-]+)\]/.exec(item.title)?.[1];
    const model = models.find(m=>m.id===config);
    if (!model) return;
    const body = (item.body || '').replace(/\r/g,'');
    const field = key => body.split('\n').find(line=>line.startsWith('- '+key+'：'))?.slice(key.length+3).trim();
    const chip = field('卡型'), count = field('卡数'), code = field('代码仓库');
    const result = body.split('\n### 实测结果\n')[1]?.split('\n### ')[0].trim();
    if (!model.chips.includes(chip) || !/^[1-9]\d{0,4}$/.test(count) ||
        !repository(code) || !result || !field('版本')) return;
    return {config, project:model.project, by:item.user.login, chip, hardware:chip+' × '+count,
      repository:code, version:field('版本').slice(0,160), result:result.slice(0,500),
      url:'https://github.com/'+atlas+'/issues/'+item.number, issue:item.number, pending:true};
  }
  async function issues() {
    const items = await get('repos/'+atlas+'/issues?state=open&sort=updated&direction=desc&per_page=100');
    return items.filter(item=>!item.pull_request && valid(item));
  }
  function pull(item, slug, project) {
    if (!valid(item) || !item.title || !item.updated_at) return;
    const merged = item.merged_at || item.pull_request?.merged_at;
    return {project, by:item.user.login, title:item.title, date:item.updated_at.slice(0,10),
      stage:merged?'merged':item.state==='closed'?'closed':item.draft?'draft':'open',
      url:'https://github.com/'+slug+'/pull/'+item.number};
  }
  async function progress() {
    const queries = Object.entries(sources).map(async ([slug,project])=>{
      const data = await get('search/issues?q=is:pr+repo:'+slug+'&sort=updated&order=desc&per_page=20');
      return data.items.map(item=>pull(item,slug,project)).filter(Boolean);
    });
    // Individual lookups take precedence over the search index, even for older PRs.
    for (const r of pulls.filter(p=>['open','draft'].includes(p.stage))) {
      const [,slug,id] = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)$/.exec(r.url);
      queries.push(get('repos/'+slug+'/pulls/'+id).then(item=>[pull(item,slug,r.project)].filter(Boolean)));
    }
    const answers = await Promise.allSettled(queries);
    const rows = answers.flatMap(a=>a.status==='fulfilled'?a.value:[]);
    if (!rows.length) throw Error('No updates');
    return {rows, partial:answers.some(a=>a.status==='rejected')};
  }
  return {issues, report, repository, draft, progress};
})();
