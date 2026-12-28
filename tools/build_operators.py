"""Index public operator entries, never infer hardware validation from a filename."""
import json
import os
from pathlib import Path
import re
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {
    'Ascend/op-plugin': 'op_plugin/ops/(?:opapi|aclops)/(.+?)Kernel(?:Npu)?(?:OpApi)?[.]cpp',
    'flagos-ai/FlagGems': 'src/flag_gems/runtime/backend/_ascend/ops/([^/]+)[.]py',
    'sgl-project/sgl-kernel-npu': 'docs/api/zh/operators/[^/]+/([^/]+)[.]md',
    'vllm-project/vllm-ascend': 'csrc/(?:[^/]+/)*([^/]+)/op_kernel/.+[.](?:cpp|h)',
    'liudun20150508/ascend-kimi-ops': 'ops/kernels/Kimi3Ops/op_kernel/([^/]+)[.]cpp',
    'CosmosMind-ai/PyPTO-FlashKDA': 'flash_kda/kernels/(bwd|recurrent_fwd)[.]py',
    'flashinfer-ai/flashinfer': 'flashinfer/(kda|kda_decode|kda_prefill|mla_kv_pack|dsa_indexer|mhc|fused_qk_norm_rope|dense_mqa|paged_mqa|kimi_k3_attn_res|kimi_k3_latent_moe|gdn_prefill|gdn_decode|fp4_gemm|fp8_batched_gemm|fp4_quantization|deep_gemm|mega_moe_v3|mega_mhc|gdn2_prefill)[.]py',
    'kvcache-ai/Mooncake': 'mooncake-transfer-engine/src/transport/ascend_transport/[^/]+/(ascend_direct_transport|hccl_transport|heterogeneous_rdma_transport)[.]cpp',
}


def group(name):
    for pattern, label in [
        ('transport', '通信与传输'), ('attention|attn|kv|kda|mla|rope|rotary|mqa|gdn|dsa', '注意力与 KV'),
        ('moe|expert|router|gating', 'MoE'), ('quant|fp[48]|int[48]', '量化'),
        ('gemm|matmul|bmm|conv|linear|^mm', '矩阵与卷积'),
        ('norm|gelu|relu|silu|swiglu|softmax|situ|sigmoid', '归一化与激活'),
        ('allreduce|allgather|reducescatter|alltoall|dispatch|combine', '通信与传输')
    ]:
        if re.search(pattern, name.lower().replace('_', '')):
            return label
    return '基础与其他'


def build(fetch):
    rows, revisions = {}, {}
    for repo, pattern in SOURCES.items():
        tree = fetch(repo)
        if tree['truncated']:
            raise ValueError(repo + ': incomplete tree')
        revisions[repo] = tree['sha']
        found = set()
        for file in tree['tree']:
            path = file['path']
            m = re.fullmatch(pattern, path)
            if file['type'] != 'blob' or not m:
                continue
            name = m[1]
            if name in ('__init__', 'index', 'README', 'utils', 'common', 'ops', 'kernel', 'config'):
                continue
            if 'FlashKDA' in repo:
                name = 'flash_kda_' + name
            if 'vllm-' in repo:
                path = path.split('/op_kernel/')[0] + '/op_kernel'
            if path in found:
                continue
            found.add(path)
            kind = ('迁移参考' if 'flashinfer' in repo else '通信组件' if 'Mooncake' in repo else
                    '昇腾文档' if 'sgl-' in repo else '昇腾代码')
            key = name.lower().replace('_', '') + ('_' if name.endswith('_') else '')
            row = rows.setdefault(key, dict(name=name, group=group(name), sources=[]))
            row['sources'].append(dict(repo=repo, kind=kind, path=path, symbol=name))
        if not found:
            raise ValueError('No matches: ' + repo)
    records = sorted(rows.values(), key=lambda r: (r['group'] == '基础与其他', r['group'], r['name'].lower()))
    data = dict(revisions=revisions, records=records, cases=json.loads((ROOT/'data/operator-cases.json').read_bytes()))
    (ROOT/'data/operators.json').write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(len(records), 'entries;', sum(len(r['sources']) for r in records), 'references')


def github(repo):
    req = Request(f'https://api.github.com/repos/{repo}/git/trees/HEAD?recursive=1')
    if os.getenv('GITHUB_TOKEN'):
        req.add_header('Authorization', 'Bearer ' + os.environ['GITHUB_TOKEN'])
    with urlopen(req, timeout=60) as response:
        return json.load(response)


if __name__ == '__main__':
    build(github)
