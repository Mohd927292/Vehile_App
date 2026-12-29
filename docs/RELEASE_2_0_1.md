# TripTrack 2.0.1 for Android

The signed installer is [vehicle_trip.apk](https://rna-triptrack-vehicle.web.app/releases/android/12/vehicle_trip.apk). Its version code is 12. SHA-256 is `42248ff26d236fbf819118ea83f2dd9b39e9d502e5b68ef9a0bf345761a676b8`.

## Install and update

1. Save open entries and finish pending uploads before moving phones. Install this APK over the current RNA Vehicle Details app. Keep its data. Versions through 1.9 require this first manual upgrade.
2. On later launches, the sign-in screen and Home check the TripTrack release site. An update starts downloading on an unmetered network. Tap **Use mobile data** to permit a metered connection. **Later** cancels the download and postpones that build until you choose to resume. Android manages downloads in the background.
3. When ready, tap **Install**. If Android asks, allow this source for RNA Vehicle Details, go back, tap **Install** again and select **Update**. After installing, you can turn that permission off. The app checks the file size, SHA-256, package, signing certificate and newer build before handing a private copy to Android.
4. Use **Check for updates** for a fresh check. An unavailable update service leaves normal app access intact. The automatic check is cached for ten minutes in the running process. It runs again on a later foreground visit. No silent installation occurs.

## Working with other devices

- Visible trip, archive and customer views follow changes to the active workspace. Five small Firestore queries watch the latest creation, edit, restoration, archive and customer update. They stop while the app is in the background. Selections and deeper pages wait for a refresh to avoid moving rows mid-action. Manual database edits outside the app may need a refresh.
- An edit, archive or restore stops if another user changed the record or the destination workspace changed. Reopen the table to review the latest version. Saving an archived draft cannot recreate its trip.
- [Rank Billing](RANK_FLEET.md) has separate calendars, exact month filters and read-only tables. Financial comparisons are disabled. No billing data is copied into TripTrack. Pending uploads and unsubmitted drafts require the original device.
- [Backup guide](BACKUPS.md) covers encrypted local snapshots and recovery. The Rank database has its own daily backup schedule with seven days of retention. Uploaded fleet media has a separate seven-day soft-delete policy.

## Release checks

The Android emulator upgraded from 1.9 to the signed test build 2.0, then installed 2.0.1 through the live update site. The original install time was preserved. A shortened APK failed verification. A replacement downloaded while the app was in the background. Android requested approval, and the next launch removed temporary update files and reported the current version.

Automated verification included 139 TripTrack tests, type checking, lint, two independent Firestore clients, four offline backup tests and a synthetic Rank upload through the real client encoder and service into TripTrack's read model. Manual approval and microphone quality on an actual phone, a live customer login and running the Windows installer on another computer remain outside these checks.

## Signed-in emulator review

Two isolated test workspaces contained 240 trips with 480 route rows. The all-vehicle table showed both destinations. The single-party view kept its own destination on the next page, and filtering a vehicle by the other destination showed only those rows. Changing the workspace switched driver rows and hid the admin-only Rank shortcuts. A second client changed trip rows while the table was open and again during backgrounding. Both changes appeared automatically. When rows were selected, the app requested a refresh and disabled export until the selection was reviewed.

Each Android 15 measurement used four vertical swipes. On the hardware-accelerated emulator the first table run recorded 14 late frames out of 203. The repeat run recorded 6 out of 209, with a median of 21 ms and a 95th percentile of 29 ms. The repeated entry form run recorded 5 out of 203. The software-rendered emulator had substantially more late frames in both screens. These figures describe the emulator and are not a phone performance guarantee.

## Future releases

Publish a higher version code with the same signing key, application ID and release credentials. The dedicated Hosting site is `rna-triptrack-vehicle` in Rank DEV. TripTrack business data stays in `vehicle2-79fd6`. The release is a single Hosting version with an immutable `/releases/android/{build}/vehicle_trip.apk` and an uncached [latest.json](https://rna-triptrack-vehicle.web.app/releases/android/latest.json). Preserve earlier APK paths. The manifest uses applicationId, version, build, bytes and lowercase sha256. Check the live binary and manifest against the reviewed local release. Never distribute an emulator build, local backup, credentials or signing key.
