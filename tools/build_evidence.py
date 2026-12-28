# Rebuild public indexes from published metadata only. Never read Issue bodies.
import json
import re
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / 'data'
GEN = 'atlas-models-v1'
# Defaults verified at the pinned catalog URLs. Counts refer to logical devices.
RUNS = {
    'verl-093': (1, 16), 'verl-094': (1, 8), 'verl-097': (1, 8),
    'verl-099': (2, 16), 'verl-100': (1, 16), 'verl-102': (1, 16),
    'verl-110': (1, 8), 'verl-111': (2, 16), 'verl-112': (2, 16),
    'verl-103': (1, 8), 'verl-118': (4, 8), 'verl-ext-006': (4, 16)
}
STRATEGIES = [
    ('显存与缓存', r'显存|峰值|OOM|KV|卸载', '固定请求长度与并发，分别记录权重加载、预填充、解码或训练峰值。'),
    ('量化与精度', r'量化|W[48]A|FP8|INT[48]', '固定校准集与评测集，比较显存、延迟和精度，不只测速度。'),
    ('并行与通信', r'并行|HCCL|分离|TP\d|EP\d|多机', '固定总设备数与批量，只改并行布局，记录通信时间与端到端吞吐。'),
    ('算子与编图', r'融合|算子|编图|图模式|Ascend C|Triton', '锁定形状和精度，先比数值误差，再分开记录预热、算子耗时和整模性能。'),
    ('训练与采样', r'GRPO|DAPO|训练|SFT|LoRA', '固定数据、随机种子和更新步数，对照损失或奖励、步时和峰值显存。'),
    ('推理调度', r'分块|投机|并发|调度|吞吐|延迟', '回放相同请求，分开记录首字延迟、输出吞吐和准确率。'),
]


def read(name):
    return json.loads((DATA / (name + '.json')).read_bytes())


def write(name, doc):
    (DATA / (name + '.json')).parent.mkdir(exist_ok=True,parents=True)
    (DATA / (name + '.json')).write_bytes((json.dumps(doc, ensure_ascii=False, indent=2)+'\n').encode())


def strategy(text):
    return [(key, prompt) for key, pattern, prompt in STRATEGIES if re.search(pattern, text, re.I)]


def runner(m):
    nodes, per = RUNS[m['id']]
    rev, path = m['url'].split('/blob/')[1].split('/', 1)
    if not re.fullmatch('[0-9a-f]{40}', rev) or not re.fullmatch(r'[\w./-]+', path) or '..' in path:
        raise ValueError(m['id'])
    env = f'默认 {nodes} 节点 × {per} 个逻辑 NPU。'
    versions = {}
    if m['id'] == 'verl-ext-006':
        setup = '按原文为 verl 应用补丁，准备 Geo3K、完整 PLE 权重和四节点 Ray；在 verl 根目录设好 RECIPE_DIR、model_path、data_path、output_path。'
        cmd = 'model_path="${model_path:?}" data_path="${data_path:?}" output_path="${output_path:?}" bash "${RECIPE_DIR:?}/examples/run_qwen3_8_flash_next_veomni.sh"'
        versions = {'framework':'592cba13531a32b69eccd490a04b795a89587854 + patch','vllm_ascend':'0.32.0rc1'}
    elif m['route'].startswith('DAPO'):
        dataset = 'Geo3K' if 'VL' in m['name'] else 'DAPO Math 17K / AIME 2024'
        setup = f'将固定版本 verl-recipe 放在 verl 根目录的 recipe/。准备 {dataset}、权重、Ray 集群和 runtime_env.yaml。在 verl 根目录设 MODEL_PATH、TRAIN_FILE、TEST_FILE、RAY_ADDRESS。'
        cmd = 'bash recipe/' + path
    else:
        setup = '在固定版本 verl 根目录准备 GSM8K、权重和 Ray，设置 MODEL_PATH、TRAIN_FILE、TEST_FILE，核对 torch_npu 及可见设备。'
        cmd = ('DEVICE=npu ' if m['id']=='verl-103' else '') + 'bash ' + path
    return env, setup, dict(nodes=nodes, devicesPerNode=per, devices=nodes*per, versions=versions,
                            revision=rev, commands=[cmd], prerequisites=setup)


def cards(catalog, curated, progress):
    projects = {p['id']:p['name'] for p in catalog['projects']}
    scenes = {p['id']:('推理' if p['group']=='推理服务' else '训练') for p in catalog['projects']}
    covered = {r.get('config') for r in curated}
    for m in catalog['models']:
        key = m['id']
        run = key in RUNS
        if key in covered or not run and (not m.get('topic') or not m.get('note') or m['note'].startswith('公开 PR')):
            continue
        scene = '训练' if run else m.get('scene', scenes[m['project']])
        path = m['route']
        tags = strategy(path)
        task = next((t for t in ['GRPO','DAPO','SFT','LoRA'] if t in path), 'inference' if scene=='推理' else None)
        env = ' / '.join(m['chips']) or '未注明卡型'
        next_step = tags[0][1] if tags else '按原文锁定版本与输入，先记录基线，再只改一项。'
        setup = '先查看来源，核对版本、数据与设备。' + next_step
        recipe = dict(task=task, commands=[], signatures=[], versions={}, next=next_step)
        if run:
            topo, setup, extra = runner(m)
            recipe.update(extra)
            env += ' · ' + topo
        pr = progress.get(m['url'])
        issues = [t['url'] for t in pr.get('issues',[])] if pr else []
        if '/issues/' in m['url']:
            issues.append(m['url'].split('#')[0])
        yield dict(id='model-'+key, generatedBy=GEN, config=key, category=m.get('topic','训练优化'),
                   scene=scene, model=m['name'], framework=projects[m['project']], project=m['project'],
                   chips=m['chips'], problem=path, solution=path, environment=env, recipe=recipe,
                   result=m.get('note') or '原仓库提供启动脚本，未在本站实测。',
                   evidence='启动脚本' if run else '经验索引', verification='已有方案',
                   limits='按原项目的版本和条件使用。逻辑设备数不能直接换算成物理卡数。' if run else '来自模型目录，未独立复测。性能数字须核对原报告，不能自动参与排名。',
                   source=m['url'], reproduce=setup, metrics=[], issues=issues,
                   prs=[{k:pr[k] for k in ('url','date','stage','by')}] if pr else [])


SYMPTOMS = [
    ('显存不足',r'\boom\b|out of memory|显存不足|爆显存|内存不足','区分权重加载、长序列、并发增大与运行后持续增长。记录峰值、进程占用和触发阶段；训练只减微批量，推理只减并发做对照。'),
    ('集合通信',r'hccl|allreduce|allgather|all.to.all|通信失败','核对各进程设备、rank 表和网络配置。检查首个异常，区分通信错误与其他进程先退出。'),
    ('超时或卡住',r'\bhang(?:ing|s)?\b|deadlock|timeout|timed out|超时|卡死|卡住','定位所有进程共同完成的最后一步，缩小输入并区分单机和多机。'),
    ('精度异常',r'nan\b|accuracy|precision loss|garbled|乱码|精度|重复输出|acceptance.*regress','固定权重、随机种子和输入，保留首个分歧位置，分别对照量化、图模式与采样设置。'),
    ('环境或导入',r'ImportError|ModuleNotFoundError|undefined symbol|no module named|cannot import|依赖冲突','核对 Python 环境、驱动、CANN、torch 与 torch_npu 的兼容版本和实际加载路径。'),
    ('启动或执行失败',r'RuntimeError|ValueError|AssertionError|fails? to start|crash|segfault|illegal memory|执行失败|启动失败|启动报错','保留首个底层错误码、版本和最小启动参数，先复测单请求或单步。'),
    ('性能回退',r'regression|throughput drop|性能下降|性能回退|吞吐下降','固定请求与环境，排除预热和编译开销，对照两个提交的原始测量值。')
]


def diagnostics(issues, prs, projects):
    links = {}
    for p in prs:
        for ref in p.get('issues', []):
            links.setdefault(ref['url'].lower(), []).append({k:p[k] for k in ['title','url','stage','date']})
    records = []
    for t in issues:
        if t['state']!='closed' or t['project'] not in projects:
            continue
        title = t['title']
        linked = links.get(t['url'].lower(),[])
        hits = [key for key, regex, _ in SYMPTOMS if re.search(regex,title,re.I)]
        if not hits and not linked:
            continue
        if not linked and re.search(r'CUDA out of memory|CUDA error: out of memory', title, re.I):
            continue
        scene = '推理' if t['project'] in ('vllm','sglang','llamacpp') else None
        records.append(dict(scene=scene, issue=t['url'], title=title, updated=t['updated'], framework=projects[t['project']],
                            project=t['project'], reason=t.get('reason'), symptoms=hits, prs=linked))
    records.sort(key=lambda r:(any(p['stage']=='merged' for p in r['prs']),bool(r['prs']),r['updated']),reverse=True)
    return dict(notice='仅按公开标题和明确关联的 PR 检索。关闭或合入均不代表复测成功。',
                groups=[dict(name=k,check=note) for k,reg,note in SYMPTOMS],records=records)


def scouting(issues, progress):
    # Key by exact public URL: edited posts must never inherit an unrelated review.
    review = read('checkpoints')
    index = {r['url']: r for r in issues['records']}
    prs = {r['url']: r for r in progress}
    rows = {}
    for url, note in review.items():
        issue = index.get(url, {})
        change = prs.get(note['change'], {})
        rows[url] = {**note, 'issueState': issue.get('state', note.get('issueState')),
                     'changeStage': change.get('stage', note.get('changeStage')),
                     'released': note.get('released'), 'verified': note.get('verified'),
                     'issueUpdated': issue.get('updated'), 'changeUpdated': change.get('date')}
    return dict(records=rows)


# Curated scopes are keyed by record id AND checked against the original source.
LEVELS = ('Operator', 'Transfer', 'Runtime', 'End-to-End', 'Quality')


def enrich(record, reviews):
    recipe = record.get('recipe') or {}
    scope = {k: recipe[k] for k in ('nodes','cards','devices','precision','parallel','versions','task',
             'batch','sequence','revision') if recipe.get(k) not in (None, {}, '')}
    scope.update(record.get('submittedScope', {}))
    review = reviews.get(record['id'], {})
    if review and review['source'] != record['source']:
        raise ValueError('Recheck experimental provenance: '+record['id'])
    scope.update(review.get('scope', {}))
    if review.get('historical'):
        record['caution'] = '仅早期补丁完成双机实测，所列后续修订未重复同条件测试。'
        record['recipe']['next'] = '在相同双机布局复测后续修订，分别检查数据量、首字延迟、吞吐和正确性。'
    record['applicability'] = scope
    for metric in record['metrics'] + record.get('referenceValues', []) + ([record['measurement']] if record.get('measurement') else []):
        level = review.get('levels', {}).get(metric['metric'], metric.get('level'))
        if level:
            if level not in LEVELS:
                raise ValueError('Unknown metric level')
            metric['level'] = level
    if 'observations' in review:
        for obs in review['observations']:
            if obs['level'] not in LEVELS or not obs.get('metric') or not obs.get('condition'):
                raise ValueError('Incomplete observation')
        record['observations'] = review['observations']


def inference_evidence(reviews, records):
    """Copy only curated source-linked groups. Never turn them into local comparisons."""
    index = {r['id']: r for r in records}
    metrics = {'ttftMs': ('TTFT', 'ms'), 'tpotMs': ('TPOT', 'ms/token'),
               'outputTokensPerSec': ('Output throughput', 'tokens/s')}
    for group in read('baselines')['records']:
        key = group['solution']
        if not key:
            continue
        record = index[key]
        if record['source'] != group['source'] or record['model'] != group['model']:
            raise ValueError('Check baseline source and model: ' + key)
        review = reviews.setdefault(key, dict(source=group['source'], scope={}))
        scope = review['scope']
        if group.get('logicalDevices'):
            scope['devices'] = group['logicalDevices']
        for k in ('nodes', 'parallel', 'cards', 'topology', 'backend', 'network', 'precision'):
            if group.get(k) is not None:
                if scope.setdefault(k, group[k]) != group[k]:
                    raise ValueError('Conflicting deployment: ' + key)
        if group['versions']:
            scope['versions'] = {k.lower(): v for k, v in group['versions'].items()}
        scope['validation'] = '公开报告，未独立复测'
        condition = {k: group[k] for k in ('chip', 'inputTokens', 'outputTokens', 'concurrency',
                                          'statistic', 'workload') if group.get(k) is not None}
        scope.setdefault('workload', {}).setdefault('groups', []).append(condition)
        for run in group['runs']:
            for field, (metric, unit) in metrics.items():
                if field in run:
                    review.setdefault('observations', []).append(
                        dict(metric=metric, level='End-to-End', unit=unit, value=run[field],
                             condition=run['label'], workload=condition))


def main():
    catalog = read('atlas')
    progress = read('progress')['records']
    doc = read('solutions')
    curated = [r for r in doc['records'] if r.get('generatedBy')!=GEN]
    records = curated + list(cards(catalog, curated, {p['url']:p for p in progress}))
    if len({r['id'] for r in records})!=len(records):
        raise ValueError('Duplicate solution')
    reviews = read('evidence')
    inference_evidence(reviews, records)
    for r in records:
        enrich(r, reviews)
        if not r.get('parent') and not r.get('referenceFor'):
            r['strategies'] = [k for k,_ in strategy(r['problem']+' '+r['solution'])]
    doc['records'] = records
    write('solutions', doc)
    for key, scene in [('training','训练'),('inference','推理'),('other',None)]:
        write('by-scene/'+key,{'records':[r for r in records if r.get('scene')==scene]})
    issues = read('issues')
    write('scouting', scouting(issues, progress))
    diag = diagnostics(issues['records'],progress,{p['id']:p['name'] for p in catalog['projects']})
    write('diagnostics',diag)
    print(len(records),'solutions;',len(diag['records']),'issue leads')


if __name__=='__main__':
    main()
