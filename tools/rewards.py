# Public metadata only. Award decisions are manual; issue text never grants AP.
import json
import os
import re
import unicodedata
from pathlib import Path
from urllib.request import Request, urlopen

DATA = Path(__file__).resolve().parents[1] / 'data'
REPO = 'vogtsw/ascend-atlas'
BASE = f'https://github.com/{REPO}/issues/'
LEVELS = [20, 50, 100, 200, 500]
RULES = {'有效提问':5, '可复现提问':15, '采纳回答':30, '修复PR':50, '合入PR':100,
         '实测经验':30, '独立复现':50, '报告失效':30}
CLAIM = re.compile(r'^\[Atlas-([a-z0-9-]+)\]\s*认领')
PR = re.compile(r'https://github\.com/([\w.-]+/[\w.-]+)/pull/([1-9]\d*)', re.ASCII)
PROOF = re.compile(r'https://(?:github\.com|gitcode\.com)/[\w.-]+/[\w.-]+/[\w./%-]+(?:#[\w.-]+)?',re.ASCII)


def read(name):
    return json.loads((DATA / (name+'.json')).read_bytes())


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def api(path):
    req = Request('https://api.github.com/'+path, headers={
        'Authorization':'Bearer '+os.environ['GITHUB_TOKEN'], 'User-Agent':'Ascend-Atlas'})
    with urlopen(req,timeout=20) as response:
        return json.load(response)


def all_issues():
    page = 1
    while True:
        rows = api(f'repos/{REPO}/issues?state=all&sort=created&direction=asc&per_page=100&page={page}')
        yield from (r for r in rows if 'pull_request' not in r)
        if len(rows)<100:
            break
        page += 1


def account(item):
    user=item['user']
    check(user['type']=='User' and user['id']>0, 'Only individual GitHub accounts')
    return dict(userId=user['id'], login=user['login'])


def catalog(issues, ledger):
    projects={p['id']:p for p in read('atlas')['projects']}
    tasks={}
    for key,spec in read('bounties').items():
        p=projects[key]
        t=p['task']
        check(t['title']==spec['title'], 'Review changed task: '+key)
        a,b,c=(spec[k] for k in ('difficulty','impact','validation'))
        check(a in range(3) and b in range(3) and c in (0,1), 'Invalid score')
        idx=min(a+b+c,4)
        for field in ('referenceCards', 'requiredCards'):
            spec.setdefault(field, None)
            check(spec[field] is None or type(spec[field]) is int and spec[field] > 0, 'Invalid card count')
        spec.setdefault('needs', [])
        tasks[key]=dict(id=key,**spec,framework=p['name'],kind=t['kind'],area=t['area'],
                        acceptance=t['accept'],context=t['context'],projectUrl=p['links'][0],
                        level='L'+str(idx+1),points=LEVELS[idx],status='待认领',claims=[])
    for item in issues.values():
        m=CLAIM.match(item['title'])
        if not m or m[1] not in tasks or item['user']['type']!='User':
            continue
        task=tasks[m[1]]
        if item['state']=='open':
            task['claims'].append(dict(issue=item['number'],**account(item)))
            task['status']='进行中'
    for event in ledger:
        task=tasks.get(event.get('bounty'))
        if task and not event.get('revoked'):
            task.update(status='已完成',winner=event['login'],award=event['id'],points=event['points'],
                        evidence=event['evidence'],issue=event['issue'],level=event['level'])
    return tasks


def decide(ledger, tasks, issues, action, number, proof, run, now, fetch=api):
    # Manual Actions runs are idempotent even when re-run after reversal.
    if any(run in (e['id'],e.get('revoked',{}).get('run')) for e in ledger):
        return
    if action=='撤销':
        event=next((e for e in ledger if e['id']==str(number)),None)
        check(event and not event.get('revoked'),'Unknown or inactive award')
        event['revoked']=dict(run=run,date=now)
        return
    item=issues[number]
    title=item['title']
    who=account(item)
    question=title.startswith('[社区提问:')
    active=[e for e in ledger if not e.get('revoked')]
    key=None
    points=RULES.get(action)
    check(points or action=='验收悬赏','Invalid action')
    group='result'
    if action in ('有效提问','可复现提问'):
        check(question,'Expected a community question')
        group='question'
        proof=BASE+str(number)
    else:
        if question:
            check(action in ('采纳回答','修复PR','合入PR'),'Expected an answer or fix')
        if action=='采纳回答':
            match=re.fullmatch(re.escape(BASE+str(number))+r'#issuecomment-([1-9]\d*)',proof)
            check(question and match,'Use an answer comment permalink from this question')
            comment=fetch(f'repos/{REPO}/issues/comments/{match[1]}')
            check(comment['html_url']==proof,'Wrong thread')
            who=account(comment)
        else:
            check(PROOF.fullmatch(proof) and '..' not in proof.split('/') and proof!=BASE+str(number),'Use a public GitHub/GitCode report or PR')
            pr=PR.fullmatch(proof)
            if action=='验收悬赏':
                claim=CLAIM.match(title)
                check(claim and claim[1] in tasks,'Expected an Atlas claim')
                key=claim[1]
                check(tasks[key]['status']!='已完成','Already awarded')
                points=tasks[key]['points']
            else:
                check(not CLAIM.match(title),'Use bounty approval for claims')
            if action in ('修复PR','合入PR'):
                check(pr,'Expected a canonical GitHub PR URL')
            if action=='独立复现':
                check(any(r.get('post')==BASE+str(number) and r.get('independent') and
                          r.get('verification')=='已复核' and r['source']==proof and
                          r['contributor'].lower()==who['login'].lower() for r in read('solutions')['records']),
                      'Independent run not verified')
            if pr:
                result=fetch(f'repos/{pr[1]}/pulls/{pr[2]}')
                check(result['html_url'].lower()==proof.lower() and not result['base']['repo']['private'],'Invalid PR')
                if question:
                    who=account(result)
                check(account(result)['userId']==who['userId'],'PR author and contributor differ')
                if action=='合入PR':
                    check(result.get('merged_at'),'PR is not merged')
            else:
                check(not re.search(r'^https://github\.com/[^/]+/[^/]+/pull/',proof,re.I),'Use the canonical PR URL')
        check(not question or who['userId']!=item['user']['id'],'No self-answer award')
        check(not any(e['group']=='question' and e['issue']==number and e['userId']==who['userId'] for e in active),'Self award')
    previous=next((e for e in active if e['issue']==number and e['group']==group),None)
    check(not any(e is not previous and e['evidence'].lower().rstrip('/')==proof.lower().rstrip('/') for e in active),'Evidence already rewarded')
    if previous:
        check(previous['userId']==who['userId'] and points>previous['points'] and
              (group=='question' or action in ('修复PR','合入PR')), 'Duplicate or conflicting award')
        previous['revoked']=dict(run=run,date=now,replaced=True)
    event=dict(id=run,issue=number,group=group,action=action,points=points,evidence=proof,date=now,**who)
    if key:
        event.update(bounty=key,level=tasks[key]['level'])
    ledger.append(event)


def profiles(issues, ledger):
    # Never parse a target login or an award from the post. Only its GitHub
    # author may change their own public label. A later reset wins.
    active = {e['userId'] for e in ledger if not e.get('revoked')}
    names = {}
    for post in sorted(issues.values(), key=lambda i: (i.get('updated_at', ''), i['number'])):
        if post['title'] != '[Atlas 昵称]' or post['user']['type'] != 'User':
            continue
        uid = post['user']['id']
        if uid not in active:
            continue
        text = unicodedata.normalize('NFKC', post.get('body') or '').strip()
        if text == '恢复默认':
            names.pop(str(uid), None)
            continue
        if text.startswith('榜单昵称:'):
            name = text[len('榜单昵称:'):].strip(' ')
            if re.fullmatch(r'[\u3400-\u9fffA-Za-z0-9][\u3400-\u9fffA-Za-z0-9_ -]{0,19}', name):
                names[str(uid)] = name
    return names


def board(issues, ledger):
    return dict(unit='AP', levels=LEVELS, rules=RULES, profiles=profiles(issues, ledger),
                rubric={'difficulty':['核对已有步骤','定位或改动单个环节','核心机制或多组件联调'],
                        'impact':['单个环境','同框架可复用','跨框架可复用'],
                        'validation':['常规验证','额外对照、跨版本或多机验证']},
                policy='难度 + 影响 + 验证 = 0 / 1 / 2 / 3 / ≥4，对应 20 / 50 / 100 / 200 / 500 AP。按验收要求定价，不按用卡量或时长计费。AP 是社区积分，不兑换现金。认领不计分，维护者验收后记入 GitHub 账号。每项悬赏只发一次，不叠加普通解决奖。',
                tasks=sorted(catalog(issues,ledger).values(),key=lambda t:-t['points']),ledger=ledger)


def main():
    path=DATA/'rewards.json'
    ledger=read('rewards')['ledger'] if path.exists() else []
    issues={item['number']:item for item in all_issues()}
    action=os.getenv('AP_ACTION') or '同步'
    if action!='同步':
        check(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch'
              and os.environ.get('GITHUB_ACTOR')=='vogtsw' and os.environ.get('GITHUB_REF')=='refs/heads/main','Owner only')
        decide(ledger,catalog(issues,ledger),issues,action,int(os.environ['AP_NUMBER']),
               os.getenv('AP_PROOF','').strip(),os.environ['GITHUB_RUN_ID'],os.environ['AWARD_DATE'])
    doc=board(issues,ledger)
    path.write_bytes((json.dumps(doc,ensure_ascii=False,indent=2)+'\n').encode())
    print('Tasks:',len(doc['tasks']),'active awards:',sum(not e.get('revoked') for e in ledger))


if __name__=='__main__':
    main()
