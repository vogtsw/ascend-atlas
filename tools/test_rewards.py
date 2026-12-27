import unittest
from rewards import board, decide, BASE


class Rewards(unittest.TestCase):
    def setUp(self):
        self.events=[]
        self.tasks={1:dict(number=1,title='[Atlas-verl] 认领：QSA',state='open',
                           user=dict(type='User',id=10,login='test-a')),
                    2:dict(number=2,title='[社区提问:verl] 问题',state='open',
                           user=dict(type='User',id=20,login='test-b'))}
        self.pr='https://github.com/example/verl/pull/5'

    def issue(self,action,n,run,proof='',owner=10,merged=True):
        def fake(path):
            return dict(html_url=proof,base={'repo':{'private':False}},merged_at=merged,
                        user=dict(type='User',id=owner,login='actor'))
        tasks={t['id']:t for t in board(self.tasks,self.events)['tasks']}
        decide(self.events,tasks,self.tasks,action,n,proof,str(run),'2026-12-26T00:10:00Z',fake)

    def test_name_uses_author_id_and_never_creates_points(self):
        post = dict(self.tasks[1], title='[Atlas 昵称]', body='榜单昵称：双卡实验室')
        posts = {1:post}
        self.assertEqual(board(posts, [])['profiles'], {})
        ledger = [dict(userId=10, points=20)]
        self.assertEqual(board(posts, ledger)['profiles'], {'10':'双卡实验室'})
        posts[2] = dict(self.tasks[2], title='[Atlas 昵称]', body='榜单昵称：别人的名字')
        posts[3] = dict(post, number=3, body='榜单昵称：bad\\nuserId:20')
        self.assertEqual(board(posts, ledger)['profiles'], {'10':'双卡实验室'})
        posts[4] = dict(post, number=4, body='恢复默认')
        self.assertEqual(board(posts, ledger)['profiles'], {})
        self.assertEqual(ledger, [dict(userId=10, points=20)])

    def test_accept_only_once(self):
        def task():
            return next(t for t in board(self.tasks,self.events)['tasks'] if t['id']=='verl')
        self.assertEqual(task()['status'],'进行中')
        self.assertFalse(self.events)
        with self.assertRaises(ValueError):
            self.issue('验收悬赏',1,11,self.pr,owner=99)
        self.issue('验收悬赏',1,12,self.pr)
        self.issue('验收悬赏',1,12,self.pr)
        self.assertEqual(len(self.events),1)
        self.assertEqual(task()['winner'],'test-a')
        self.assertEqual(task()['points'],200)
        with self.assertRaises(ValueError):
            self.issue('合入PR',2,13,self.pr)
        self.issue('撤销',12,14)
        self.assertEqual(task()['status'],'进行中')
        self.assertIn('revoked',self.events[0])

    def test_only_highest_active_for_question_and_answer(self):
        self.issue('有效提问',2,1)
        self.issue('可复现提问',2,2)
        comment=BASE+'2#issuecomment-5'
        with self.assertRaises(ValueError):
            self.issue('采纳回答',2,3,comment,owner=20)
        self.issue('采纳回答',2,4,comment)
        self.issue('修复PR',2,5,self.pr)
        with self.assertRaises(ValueError):
            self.issue('合入PR',2,6,self.pr,merged=False)
        self.issue('合入PR',2,7,self.pr)
        self.assertEqual([(r['userId'],r['points']) for r in self.events if 'revoked' not in r],[(20,15),(10,100)])


if __name__=='__main__':
    unittest.main()
