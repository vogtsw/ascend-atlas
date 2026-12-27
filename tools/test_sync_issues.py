import unittest
from unittest.mock import patch

import sync_issues as sync


class LinkedIssues(unittest.TestCase):
    def test_require_explicit_device_or_review_and_same_repository(self):
        pr = "https://github.com/org/demo/pull/1"
        ref = "https://github.com/Org/Demo/issues/2"
        row = dict(url=pr, title="Update attention", references=[ref, ref.replace("Org", "Other")])
        self.assertEqual(sync.linked_candidates([row], {}), {})
        expected = {"org/demo": {2}}
        self.assertEqual(sync.linked_candidates([row], {pr: ref}), expected)
        row["title"] = "[NPU] Update attention"
        self.assertEqual(sync.linked_candidates([row], {}), expected)
        row["context_only"] = True
        self.assertEqual(sync.linked_candidates([row], {}), {})

    @patch("sync_issues.query")
    def test_only_current_public_issues_and_no_inferred_resolution(self, query):
        def response(n, stamp=sync.START, private=False):
            item = dict(url=f"https://github.com/Org/Demo/issues/{n}", title="test",
                        updatedAt=stamp, createdAt=stamp, state="OPEN", stateReason="REOPENED")
            return dict(isPrivate=private, issueOrPullRequest=item)

        query.side_effect = [response(1), response(2, private=True), response(3, "2026-01-01T00:00:00Z"),
                             dict(isPrivate=False, issueOrPullRequest={}), None, response(17)]
        rows = {}
        sync.collect_linked("org/demo", "demo", range(1, 7), rows)
        self.assertEqual(len(rows), 1)
        row = rows["https://github.com/org/demo/issues/1"]
        self.assertEqual((row["state"], row["reason"]), ("open", "reopened"))


if __name__ == "__main__":
    unittest.main()
