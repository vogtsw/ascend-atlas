"""Keep approved public solution cards, never import private notes or arbitrary comments."""
import json
import math
import os
import re
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen

FILE = Path(__file__).resolve().parents[1] / 'data/solutions.json'
SITE = 'https://github.com/vogtsw/ascend-atlas/issues/'
REPO = r'([A-Za-z0-9_][\w.-]*/[A-Za-z0-9_][\w.-]*)'
PULL = re.compile(r'https://github\.com/' + REPO + r'/pull/([1-9]\d*)', re.ASCII)
MR = re.compile(r'https://gitcode\.com/' + REPO + r'/merge_requests/([1-9]\d*)', re.ASCII)
KINDS = ['问题修复', '训练优化', '推理优化', '算子优化']


def reference_card(item, fields):
    source = fields['方案链接']
    if not re.fullmatch(r'https://(?:github\.com|gitcode\.com|huggingface\.co|(?:www\.)?modelscope\.cn|arxiv\.org|(?:www\.)?hiascend\.com)/[\w./%~-]+(?:#[-\w.]+)?', source, re.ASCII):
        raise ValueError('Missing public report URL')
    if fields['方向'] not in KINDS or not all(fields[k].strip() for k in ['框架','卡型','测试条件','指标','单位']):
        raise ValueError('Incomplete public baseline')
    value = float(fields['参考值'])
    if not math.isfinite(value):
        raise ValueError('Invalid reference value')
    metric, unit = fields['指标'][:60], fields['单位'][:30]
    return dict(id=f"atlas-{item['number']}", category=fields['方向'], model=fields.get('模型','')[:90],
                framework=fields['框架'][:70], chips=[fields['卡型'][:40]], problem=metric+'参考值',
                baselineOrigin='public', referenceFor=fields.get('关联方案',''), source=source,
                referenceValues=[dict(metric=metric, value=value, unit=unit)], metrics=[], issues=[], prs=[],
                environment=fields['测试条件'][:350], result=f"{metric}：{fields['参考值']} {unit}",
                solution='引用原作者公开测量数据', limits=fields.get('限制','')[:350],
                verification='公开资料', post=SITE+str(item['number']), contributor=item['user']['login'],
                reviewed=item['updated_at'][:10])


def parse_card(item):
    """Only called on an explicit maintainer approval, using the event's frozen text."""
    fields = dict(re.findall(r'^- ([^\n：]+)：(.*)$', item['body'].replace('\r', ''), re.M))
    if fields.get('来源类型') == '公开基线':
        return reference_card(item, fields)
    issue, source = fields['原问题'], fields['方案链接'].rstrip('/')
    if not re.fullmatch(r'https://(?:github\.com|gitcode\.com|huggingface\.co|(?:www\.)?modelscope\.cn|arxiv\.org|(?:www\.)?hiascend\.com)/[\w./%~-]+(?:#[-\w.]+)?', issue):
        raise ValueError('Invalid public issue URL')
    if not re.fullmatch(r'https://(?:github\.com|gitcode\.com)/[\w.-]+/[\w./-]+', source) or issue == source:
        raise ValueError('Invalid solution link')
    if fields['方向'] not in KINDS or not all(fields[k].strip() for k in ['框架', '解决方法', '结果', '复现']):
        raise ValueError('Check solution template')
    issues = [issue]
    question = fields.get('本站提问', '')
    if question != issue and re.fullmatch(re.escape(SITE) + r'[1-9]\d*', question):
        issues.append(question)
    framework, chip = fields['框架'][:70], fields.get('卡型', '')[:40]
    prs = [dict(url=source, stage='unknown', date='')] if PULL.fullmatch(source) or MR.fullmatch(source) else []
    row = dict(id=f"atlas-{item['number']}", category=fields['方向'], model=fields.get('模型', '')[:90],
                framework=framework, chips=[chip] if chip else [], problem=item['title'][len('[方案跟踪] '):][:120],
                solution=fields['解决方法'][:350], reproduce=fields['复现'][:350], environment=chip or '见复现说明',
                result=fields['结果'][:350], limits='社区提交，适用范围请核对原文。', metrics=[], source=source,
                issues=issues, post=SITE+str(item['number']), contributor=item['user']['login'],
                prs=prs, verification='已有方案', reviewed=item['updated_at'][:10])
    if fields.get('基线'):
        outcome = fields['实验结果']
        if outcome not in ['仅本轮实测', '复现成功', '有提升', '无提升', '出现回退', '复现失败']:
            raise ValueError('Unknown experiment outcome')
        row.update(parent=fields['基线'], outcome=outcome, sameConditions=fields.get('对照条件') == '同条件对照')
        if fields.get('指标') and not fields.get('基线值'):
            value = float(fields['本轮值'])
            if not math.isfinite(value):
                raise ValueError('Invalid measurement')
            row.update(sameConditions=False, outcome='复现失败' if outcome=='复现失败' else '仅本轮实测', measurement=dict(metric=fields['指标'][:60], value=value))
        elif fields.get('指标'):
            values = [float(fields[k]) for k in ('基线值', '本轮值')]
            if not all(map(math.isfinite, values)):
                raise ValueError('Invalid benchmark')
            row['metrics'] = [dict(metric=fields['指标'][:60], before=values[0], after=values[1], unit='')]
    return row


def card(item):
    row = parse_card(item)
    fields = dict(re.findall(r'^- ([^\n：]+)：(.*)$', item['body'].replace('\r', ''), re.M))
    scope = {}
    for key, label in {'nodes':'节点数','cards':'物理卡数','topology':'部署拓扑','network':'网络',
                       'backend':'通信后端','transport':'传输方式','parallel':'并行策略',
                       'workload':'工作负载','revision':'实测修订','versions':'软件版本'}.items():
        value = fields.get(label, '').strip()
        if not value:
            continue
        if key in ('nodes','cards'):
            if not re.fullmatch('[1-9][0-9]{0,5}', value):
                raise ValueError('Invalid hardware count')
            value = int(value)
        elif key == 'versions':
            pairs = [v.strip().split('=', 1) for v in re.split('[,;，；]', value)]
            value = {k.strip():v.strip() for k,v in pairs} if all(len(pair)==2 for pair in pairs) else {'reported':value}
        scope[key] = value
    if scope:
        row['submittedScope'] = scope
    level = fields.get('指标层级')
    if level and level not in ('Operator','Transfer','Runtime','End-to-End','Quality'):
        raise ValueError('Unknown metric level')
    for metric in row['metrics'] + row.get('referenceValues', []) + ([row['measurement']] if 'measurement' in row else []):
        if level:
            metric['level'] = level
        if fields.get('单位'):
            metric['unit'] = fields['单位'][:30]
    return row


def apply_event(records, event):
    item = event.get('issue', {})
    label = event.get('label', {}).get('name')
    if 'pull_request' in item or not item.get('number'):
        return
    post = SITE+str(item['number'])
    current = next((r for r in records if r.get('post') == post), None)
    if event.get('action') == 'deleted' or (label == '已收录' and event['action'] == 'unlabeled'):
        if current:
            records.remove(current)
        return
    if label == '已收录' and item['title'].startswith('[方案跟踪] '):
        new = card(item)
        if new.get('referenceFor') and not any(r['id']==new['referenceFor'] and r!=current for r in records):
            raise ValueError('Unknown public baseline target')
        related = new.get('parent') or new.get('referenceFor')
        base = next((r for r in records if r['id'] == related), None)
        if new['category'] in ('推理优化', '训练优化'):
            new['scene'] = new['category'][:2]
        elif base and base.get('scene') and all(base.get(k) == new.get(k) for k in ('category', 'model', 'framework')):
            new['scene'] = base['scene']
        if new.get('parent'):
            ancestors = {r['id']: r.get('parent') for r in records}
            seen = {new['id']}
            parent = new['parent']
            while parent:
                if parent in seen or parent not in ancestors:
                    raise ValueError('Missing or circular baseline')
                seen.add(parent)
                parent = ancestors[parent]
        if current:
            records.remove(current)
        records.insert(0, new)
        current = new
    if not current:
        return
    labels = {v['name'] for v in item['labels']}
    if current.get('baselineOrigin') == 'public':
        current['verification'] = '已失效' if '已失效' in labels else '公开资料'
        return
    current['verification'] = next((v for v in ['已失效', '已复核', '社区复现', '作者实测'] if v in labels), '已有方案')
    if current.get('parent'):
        base = next((r for r in records if r['id']==current['parent']), None)
        authors = {p.get('by','').lower() for p in (base or {}).get('prs',[])}
        authors.add((base or {}).get('contributor','').lower())
        current['independent'] = bool(base and '独立复现' in labels and current['verification']=='已复核'
            and current['outcome'] in ('复现成功','有提升','无提升') and current.get('sameConditions')
            and current.get('chips') and current.get('metrics') and current['source']!=base['source']
            and current['contributor'].lower() not in authors and base.get('verification')!='已失效' and not base.get('caution'))
    for pr in current['prs']:
        if MR.fullmatch(pr['url']):
            pr['stage'] = next((v for k,v in [('已合入','merged'),('关闭未合入','closed'),('评审中','open')] if k in labels), 'unknown')
            pr['date'] = item['updated_at'][:10]


def update_pr(pr):
    # Never send the repo token to a contributor-provided host or arbitrary API path.
    match = PULL.fullmatch(pr['url'])
    if not match or pr['stage'] == 'merged':
        return
    slug, number = match.groups()
    headers = {'User-Agent':'Ascend-Atlas'}
    if os.getenv('GITHUB_TOKEN'):
        headers['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
    req = Request(f'https://api.github.com/repos/{slug}/pulls/{number}', headers=headers)
    with urlopen(req, timeout=15) as response:
        item = json.load(response)
    if item['html_url'].lower() != pr['url'].lower() or item['base']['repo']['private']:
        raise ValueError('Not the requested public PR')
    stage = 'merged' if item['merged_at'] else 'closed' if item['state'] == 'closed' else 'draft' if item['draft'] else 'open'
    pr.update(stage=stage, date=item['updated_at'][:10], by=(item.get('user') or {}).get('login', 'ghost'))
    pr.pop('stale', None)


def main():
    doc = json.loads(FILE.read_bytes())
    records = doc['records']
    if os.getenv('GITHUB_EVENT_NAME') == 'issues':
        apply_event(records, json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_bytes()))
    for r in records:
        for pr in r['prs']:
            try:
                update_pr(pr)
            except (URLError, TimeoutError, ValueError, KeyError):
                pr['stale'] = True
                print('::warning::PR status unavailable for', r['id'])
    FILE.write_bytes((json.dumps(doc, ensure_ascii=False, indent=2)+'\n').encode())


if __name__ == '__main__':
    main()
