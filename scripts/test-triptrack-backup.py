"""Offline Windows integration checks. All records are synthetic."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("triptrack", Path(__file__).with_name("backup-triptrack.py"))
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)

TIME = "2026-12-29T02:00:00.000001Z"
RECORD = {
    "name": backup.ROOT + "/workspaces/unlisted/loads/a",
    "fields": {"text": {"stringValue": "SYNTHETIC\n☀"},
               "exact": {"integerValue": "9223372036854775807"}},
    "createTime": TIME,
    "updateTime": TIME,
}


class Demo(backup.Firestore):
    def __init__(self):
        self.queries = 0
        self.size = 1
        self.rows = [{"document": RECORD}]

    def request(self, suffix, body=None):
        if suffix.startswith("/workspaces?"):
            assert "readTime=" in suffix and "showMissing=true" in suffix
            return {"documents": [{"name": backup.ROOT + "/workspaces/unlisted"}]}
        if suffix == ":runAggregationQuery":
            query = body["structuredAggregationQuery"]["structuredQuery"]["from"][0]
            assert query["allDescendants"]
            if query["collectionId"] != "tripEntries":
                assert body["readTime"] == TIME
            count = self.size if query["collectionId"] == "loads" else 0
            return [{"readTime": TIME, "result": {
                "aggregateFields": {"n": {"integerValue": str(count)}}}}]
        assert body["readTime"] == TIME
        if suffix in (":listCollectionIds", "/workspaces/unlisted:listCollectionIds"):
            return {"collectionIds": ["futureGroup"]}
        assert suffix == ":runQuery"
        self.queries += 1
        return self.rows


class BackupTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store = Path(temp.name)
        self.api = Demo()
        p = patch.multiple(backup, STORE=self.store, Firestore=lambda: self.api)
        p.start()
        self.addCleanup(p.stop)

    def save(self, index):
        day = f"2026-12-{index:02d}"
        return backup.save(day, self.store / f"triptrack-{day}.dpapi")

    def test_retention_and_corruption(self):
        for i in range(1, 9):
            self.save(i)
        files = backup.snapshots()
        self.assertEqual(len(files), 7)
        self.assertEqual(files[0].name, "triptrack-2026-12-02.dpapi")
        data = backup.open_snapshot(files[-1])
        self.assertEqual(data["documents"], [RECORD])
        self.assertIn("futureGroup", data["counts"])
        self.assertNotIn(json.dumps(RECORD).encode(), files[-1].read_bytes())
        files[-1].write_bytes(files[-1].read_bytes()[:-20])
        with self.assertRaises(RuntimeError):
            self.save(9)
        self.assertTrue(files[0].exists())

    def test_read_cap_blocks_before_transfer(self):
        self.api.size = backup.MAX_DOCS + 1
        with self.assertRaises(RuntimeError):
            self.save(1)
        self.assertEqual(self.api.queries, 0)
        self.assertEqual(backup.snapshots(), [])

    def test_partial_transfer_keeps_last_good_and_gate(self):
        self.save(1)
        self.api.rows = []
        with self.assertRaises(RuntimeError):
            self.save(2)
        with self.assertRaises(RuntimeError):
            self.save(2)
        self.assertEqual(self.api.queries, 2)
        self.assertEqual(len(backup.snapshots()), 1)

    def test_duplicate_document_rejected(self):
        self.api.size = 2
        self.api.rows *= 2
        with self.assertRaises(RuntimeError):
            self.save(1)
        self.assertEqual(backup.snapshots(), [])


if __name__ == "__main__":
    unittest.main()
