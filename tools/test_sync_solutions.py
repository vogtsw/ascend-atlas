import unittest
from unittest.mock import patch
import sync_solutions as sync


class TrackingTest(unittest.TestCase):
    def test_approved_scope_preserves_units_and_backend(self):
        item = dict(number=50, title='[方案跟踪] 结果', updated_at='2026-12-28', user={'login':'tester'},
                    body="""- 来源类型：公开基线
- 方案链接：https://github.com/org/example/pull/42
- 框架：vLLM
- 方向：推理优化
- 测试条件：同一传输路径
- 卡型：950DT
- 通信后端：Mooncake
- 软件版本：CANN=9.2;vllm=123abc
- 部署拓扑：PD
- 节点数：2
- 指标层级：Transfer
- 指标：传输延迟
- 参考值：4
- 单位：ms""")
        row = sync.card(item)
        self.assertEqual(row['referenceValues'][0]['level'], 'Transfer')
        self.assertEqual(row['submittedScope']['nodes'], 2)
        self.assertEqual(row['submittedScope']['versions']['vllm'], '123abc')
        self.assertEqual(row['submittedScope']['backend'], 'Mooncake')

    def test_reference_does_not_count_as_local_evidence(self):
        rows = [{'id':'base'}]
        body = """- 来源类型：公开基线
- 关联方案：base
- 方案链接：https://arxiv.org/abs/2501.12345
- 框架：Example
- 方向：训练优化
- 测试条件：单机四卡
- 卡型：910B3
- 指标：训练吞吐
- 参考值：131.72
- 单位：tokens/s"""
        item = dict(number=56,title='[方案跟踪] 参考',updated_at='2026-12-26',user={'login':'test'},
                    body=body,labels=[{'name':'已收录'},{'name':'已复核'}])
        sync.apply_event(rows,dict(action='labeled',label={'name':'已收录'},issue=item))
        self.assertEqual(rows[0]['verification'],'公开资料')
        self.assertEqual(rows[0]['referenceFor'],'base')
        self.assertNotIn('parent',rows[0])
        self.assertEqual(rows[0]['referenceValues'][0]['value'],131.72)
        self.assertEqual(rows[0]['metrics'],[])
        item['body']=body.replace('131.72','NaN')
        with self.assertRaises(ValueError):
            sync.card(item)

    def test_approval_tracks_negative_result_without_losing_baseline(self):
        rows = [{'id':'base'}]
        item = dict(number=55, title='[方案跟踪] 复测', updated_at='2026-12-26', user={'login':'tester'},
                    labels=[{'name':'已收录'}], body="""- 原问题：https://github.com/org/example/issues/1
- 本站提问：https://github.com/vogtsw/ascend-atlas/issues/11
- 方案链接：https://github.com/org/example/pull/4
- 框架：Example
- 方向：训练优化
- 解决方法：减少中间缓冲
- 复现：相同输入
- 结果：精度下降
- 实验结果：出现回退
- 对照条件：同条件对照
- 指标：accuracy (%)
- 基线值：96
- 本轮值：90
- 基线：base""")
        event = dict(action='labeled', label={'name':'已收录'}, issue=item)
        sync.apply_event(rows, event)
        self.assertEqual(rows[0]['parent'], 'base')
        self.assertEqual(len(rows[0]['issues']), 2)
        self.assertEqual(rows[0]['metrics'][0]['after'], 90)
        self.assertEqual(rows[0]['outcome'], '出现回退')
        single = sync.card(dict(item,body=item['body'].replace('基线值：96','基线值：')))
        self.assertFalse(single['sameConditions'])
        self.assertEqual(single['measurement']['value'],90)
        self.assertEqual(single['metrics'],[])
        self.assertEqual(rows[0]['contributor'], 'tester')
        with patch.object(sync, 'urlopen') as get:
            get.return_value.__enter__.return_value.read.return_value = (
                '{"html_url":"https://github.com/org/example/pull/4", "base":{"repo":{"private":false}},'
                '"merged_at":"2026-12-26","user":{"login":"author"},"updated_at":"2026-12-26"}')
            sync.update_pr(rows[0]['prs'][0])
        self.assertEqual(rows[0]['prs'][0]['stage'], 'merged')
        self.assertEqual(rows[0]['prs'][0]['by'], 'author')
        self.assertEqual(rows[0]['verification'], '已有方案')
        sync.apply_event(rows, dict(event,action='unlabeled'))
        self.assertEqual(rows, [{'id':'base'}])
        item['body'] = item['body'].replace('https://github.com/org/example/pull/4','https://example.org/test/1')
        with self.assertRaises(ValueError):
            sync.apply_event(rows, event)


    def test_independent_requires_review_distinct_author_and_paired_evidence(self):
        rows=[dict(id='s', source='https://github.com/a/b/pull/1', contributor='alice')]
        item=dict(number=21,title='[方案跟踪] 验证', updated_at='2026-12-26', user={'login':'bob'},
                  labels=[{'name':'已收录'},{'name':'已复核'},{'name':'独立复现'}],body="""- 原问题：https://github.com/a/b/pull/1
- 方案链接：https://github.com/bob/report/pull/2
- 方向：推理优化
- 框架：test
- 卡型：A3
- 解决方法：校验
- 复现：同一配置重复三次
- 结果：一致
- 实验结果：复现成功
- 对照条件：同条件对照
- 指标：耗时 ms
- 基线值：10
- 本轮值：10
- 基线：s""")
        event=dict(action='labeled',label={'name':'已收录'},issue=item)
        sync.apply_event(rows,event)
        self.assertTrue(rows[0]['independent'])
        item['user']['login']='Alice'
        sync.apply_event(rows,event)
        self.assertFalse(rows[0]['independent'])
        item['user']['login']='bob'
        item['labels'].pop()
        sync.apply_event(rows,event)
        self.assertFalse(rows[0]['independent'])


if __name__ == '__main__':
    unittest.main()
