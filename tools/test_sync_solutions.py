import unittest
from unittest.mock import patch
import sync_solutions as sync


class TrackingTest(unittest.TestCase):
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


if __name__ == '__main__':
    unittest.main()
