# TripTrack Firestore snapshots

The Windows task **TripTrack - daily Firestore backup** runs at 17:10 local time. It can catch up when available and retry a failure once after one hour. It requires this Windows account signed in, the computer awake, a network connection and a valid Google Cloud CLI session with read access to `vehicle2-79fd6`. No credential is stored in the task. No client APK needs administrative rights.

## Scope

- The default Firestore database is read only. The script never sends a write, restore or delete to Google. It uses one server-provided [read time](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/listCollectionIds) for all counts and records.
- It discovers root and workspace collections, including workspaces with missing parent documents. Collection-group queries capture those collections across legacy and current data. It preserves the original Firestore field representations, full document paths and timestamps. This includes staff, trip entries, loads, archived trips, vehicles, parties, drivers, customers and sender records. New nesting outside these collection groups would require updating the discovery code.
- This is a local Firestore data snapshot. Firebase Authentication credentials, rules, indexes, storage objects, unsent app drafts and the separate Rank Billing project are outside its scope.
- The encrypted files reside in `%LOCALAPPDATA%\TripTrack\Backups`. [Windows DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) binds decryption to this Windows profile and normally this computer. Retain the working profile and machine. This is local recovery protection for unwanted data changes, with no independent recovery guarantee after device loss or a Windows reset.
- Each completed archive is decrypted and compared byte for byte with the original in memory. Record counts, path uniqueness and project identity are checked before publication. The prior seven completed snapshots remain available if a transfer fails. No existing legacy exports are touched.
- A count check blocks transfers over 10,000 documents. Response data is capped at 128 MiB. One transfer can begin per [Pacific quota day](https://firebase.google.com/docs/firestore/pricing), even after an interrupted transfer. Existing snapshots are verified locally on repeated runs. Counts and discovery also consume some reads. The script cannot establish how much of the daily allowance other devices used. Review usage and the storage plan if the app approaches this ceiling.

## Verify and maintain

Run in PowerShell from the TripTrack project. Install uses a private copy, so rerun the installer after reviewing any backup code change. The interpreter is Python 3.11+ for Windows. The Google Cloud CLI is the standard per-user installation.

```powershell
python -I -B scripts/test-triptrack-backup.py
& .\scripts\install-triptrack-backup.ps1
Get-ScheduledTaskInfo -TaskName 'TripTrack - daily Firestore backup'
Get-Content "$env:LOCALAPPDATA\TripTrack\Backups\status.txt"
python -I "$env:LOCALAPPDATA\TripTrack\Backups\backup-triptrack.py" --verify
```

The tests use temporary synthetic records. Verification is offline and checks every retained file. For a first snapshot, start the scheduled task manually or run the installed script without `--verify`. Normal exit code is 0. Investigate a stale date, an error in the status file, or a nonzero result. Check Google Cloud sign-in and network availability first. Leave the read gate intact after a partial transfer.

## Recovery

Keep the original archive encrypted. Open a selected archive in memory with `open_snapshot(path)` from the installed script under the original Windows account. Its `documents` array contains Firestore REST document structures. For recovery testing, use a separate offline emulator, preserve full document paths and typed fields, and compare names, counts and business values before considering any live changes. Server-managed document times are evidence and cannot be assigned as native timestamps on a new write. Never merge legacy records into unrelated users. The script deliberately provides no automatic live restore.
