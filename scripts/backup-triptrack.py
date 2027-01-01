"""Read-only TripTrack Firestore snapshots for one Windows account. No dependencies."""
from __future__ import annotations

import argparse
import ctypes
import datetime as dt
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

PROJECT = "vehicle2-79fd6"
ROOT = f"projects/{PROJECT}/databases/(default)/documents"
API = "https://firestore.googleapis.com/v1/" + ROOT
SCHEMA = {
    "customers", "drivers", "fromcustomers", "parties", "staff", "tripEntries",
    "vehicles", "loads", "workspaces", "archivedTrips",
}
MAX_DOCS = 10_000
MAX_BYTES = 128 * 1024 * 1024
KEEP = 7
LOCAL = Path(os.environ["LOCALAPPDATA"])
STORE = LOCAL / "TripTrack" / "Backups"
GCLOUD = LOCAL / "Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd"
POWERSHELL = Path(os.environ["SYSTEMROOT"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
NAME = re.compile(r"triptrack-\d{4}-\d\d-\d\d\.dpapi")


def check(condition: bool, message: str):
    if not condition:
        raise RuntimeError(message)


class Blob(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("data", ctypes.c_void_p)]


def dpapi(data: bytes, *, decrypt=False) -> bytes:
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.addressof(buffer))
    output = Blob()
    fn = (ctypes.windll.crypt32.CryptUnprotectData if decrypt
          else ctypes.windll.crypt32.CryptProtectData)
    # CRYPTPROTECT_UI_FORBIDDEN only. Never set CRYPTPROTECT_LOCAL_MACHINE.
    check(fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output)),
          "Windows could not protect or open this backup for this user")
    try:
        return ctypes.string_at(output.data, output.size)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(output.data))


def run_hidden(*args: str) -> str:
    return subprocess.run(
        args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, timeout=180, check=True,
        creationflags=subprocess.CREATE_NO_WINDOW, text=True,
    ).stdout.strip()


def quota_day() -> str:
    # Align the gate to Firestore's reset even when Windows is set to IST.
    value = run_hidden(str(POWERSHELL), "-NonInteractive", "-NoProfile", "-Command",
                       "[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([datetime]::UtcNow,"
                       "'Pacific Standard Time').ToString('yyyy-MM-dd')")
    return dt.date.fromisoformat(value).isoformat()


class Firestore:
    def __init__(self):
        token = run_hidden(str(GCLOUD), "auth", "print-access-token", "--quiet")
        check(token and "\n" not in token, "Google Cloud sign-in required")
        self.headers = {"Authorization": "Bearer " + token, "x-goog-user-project": PROJECT,
                        "Content-Type": "application/json"}
        self.remaining = MAX_BYTES

    def request(self, suffix, body=None):
        req = urllib.request.Request(
            API + suffix, None if body is None else json.dumps(body).encode(), self.headers,
        )
        with urllib.request.urlopen(req, timeout=120) as response:
            raw = response.read(self.remaining + 1)
            self.remaining -= len(raw)
            check(self.remaining >= 0, "Backup exceeds local size limit")
            return json.loads(raw)

    def count(self, group, at=None):
        rows = self.request(":runAggregationQuery", {
            "structuredAggregationQuery": {
                "structuredQuery": self.query(group),
                "aggregations": [{"alias": "n", "count": {"upTo": str(MAX_DOCS + 1)}}],
            },
            **({"readTime": at} if at else {}),
        })
        row, = [row for row in rows if "result" in row]
        return int(row["result"]["aggregateFields"]["n"]["integerValue"]), row["readTime"]

    @staticmethod
    def query(group):
        return {"from": [{"collectionId": group, "allDescendants": True}]}

    def discover(self, at):
        # Missing workspace parents do not appear in runQuery. Discover their
        # children too, even if the corresponding staff profile has been removed.
        groups = SCHEMA.copy()
        parents = [""]
        token = ""
        while True:
            params = {"readTime": at, "showMissing": "true", "pageSize": 100,
                      "mask.fieldPaths": "__name__", "pageToken": token}
            page = self.request("/workspaces?" + urllib.parse.urlencode(params))
            for doc in page.get("documents", []):
                path = doc["name"].removeprefix(ROOT)
                check(path.startswith("/workspaces/") and path.count("/") == 2,
                      "Unexpected workspace path")
                parents.append(urllib.parse.quote(path))
            check(len(parents) <= 101, "Review workspace discovery limit")
            token = page.get("nextPageToken")
            if not token:
                break
        for parent in parents:
            token = ""
            while True:
                page = self.request(parent + ":listCollectionIds",
                                    {"readTime": at, "pageSize": 100, "pageToken": token})
                groups.update(page.get("collectionIds", []))
                check(len(groups) <= 50, "Review group discovery limit")
                token = page.get("nextPageToken")
                if not token:
                    break
        return groups

    def snapshot(self, marker, day):
        count, at = self.count("tripEntries")
        counts = {"tripEntries": count}
        for group in sorted(self.discover(at) - counts.keys()):
            counts[group], _ = self.count(group, at)
        check(0 < sum(counts.values()) <= MAX_DOCS, "Review document quota before backup")
        # Exclusive creation prevents two scheduled or manual copies consuming
        # the read budget. Leave the gate intact even if a transfer fails.
        with marker.open("x", encoding="ascii") as file:
            file.write(day)
        docs = []
        for group, count in counts.items():
            if count:
                rows = self.request(":runQuery", {
                    "structuredQuery": {**self.query(group), "limit": count + 1},
                    "readTime": at,
                })
                docs.extend(row["document"] for row in rows if "document" in row)
        return {"format": 1, "root": ROOT, "readTime": at, "counts": counts,
                "documents": docs}


def validate(snapshot):
    check(snapshot["format"] == 1 and snapshot["root"] == ROOT, "Unexpected archive type")
    dt.datetime.fromisoformat(snapshot["readTime"].replace("Z", "+00:00"))
    counts = dict.fromkeys(snapshot["counts"], 0)
    check(SCHEMA <= counts.keys(), "Archive group missing")
    names = set()
    for doc in snapshot["documents"]:
        name = doc["name"]
        check(name.startswith(ROOT + "/") and name not in names, "Wrong or duplicate path")
        names.add(name)
        path = name[len(ROOT) + 1:].split("/")
        check(len(path) % 2 == 0 and "updateTime" in doc and "createTime" in doc,
              "Incomplete document")
        counts[path[-2]] += 1
    check(0 < len(names) <= MAX_DOCS and counts == snapshot["counts"],
          "Snapshot count mismatch")


def open_snapshot(path: Path, expected=None):
    raw = gzip.decompress(dpapi(path.read_bytes(), decrypt=True))
    if expected is not None:
        check(raw == expected, "Encryption round trip mismatch")
    data = json.loads(raw)
    validate(data)
    return data


def snapshots():
    return sorted(p for p in STORE.iterdir()
                  if NAME.fullmatch(p.name) and p.is_file() and not p.is_symlink())


def save(day, target):
    marker = STORE / "last-attempt.txt"
    if marker.exists():
        if marker.read_text(encoding="ascii").splitlines()[0] >= day:
            raise RuntimeError("Read gate active after partial transfer. Check on next quota day")
        marker.unlink()
    data = Firestore().snapshot(marker, day)
    validate(data)
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    candidate = target.with_suffix(".tmp")
    with candidate.open("xb") as file:
        file.write(dpapi(gzip.compress(raw, compresslevel=5)))
        file.flush()
        os.fsync(file.fileno())
    verified = open_snapshot(candidate, raw)
    candidate.rename(target)
    # Never prune anything on a failed backup or if a retained archive is broken.
    files = snapshots()
    if len(files) > KEEP:
        for path in files[-KEEP:]:
            open_snapshot(path)
        for path in files[:-KEEP]:
            path.unlink()
    return verified


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true", help="Check all backups offline")
    args = parser.parse_args()
    STORE.mkdir(parents=True, exist_ok=True)
    if args.verify:
        paths = snapshots()
        check(paths, "No backup available")
    else:
        day = quota_day()
        paths = [STORE / f"triptrack-{day}.dpapi"]
    for path in paths:
        data = open_snapshot(path) if args.verify or path.exists() else save(day, path)
        print(path.name, len(data["documents"]), "documents", data["readTime"],
              "sha256", hashlib.sha256(path.read_bytes()).hexdigest(), flush=True)
    if not args.verify:
        (STORE / "status.txt").write_text(
            f"Verified {path.name} {len(data['documents'])} documents {data['readTime']}\n",
            encoding="ascii",
        )


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # No HTTP bodies, document IDs, workspace names, tokens or exception traces in logs.
        label = type(error).__name__
        if isinstance(error, urllib.error.HTTPError):
            label += f" {error.code}"
        elif isinstance(error, RuntimeError):
            label += " " + str(error)
        message = f"{dt.datetime.now(dt.timezone.utc).isoformat()} Failed {label}\n"
        print(message, file=sys.stderr)
        if "--verify" not in sys.argv and STORE.is_dir():
            (STORE / "status.txt").write_text(message, encoding="ascii")
        sys.exit(1)
