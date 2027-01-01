# TripTrack

React Native Android app for recording trips, vehicles, party destinations, and customers. See [the project audit](docs/PROJECT_AUDIT.md) for the data model, known problems, verification, and modernization plan.

The current release is **2.0.1, Android version code 12**. See [installation and updates](docs/RELEASE_2_0_1.md), [Rank Billing integration](docs/RANK_FLEET.md), [backups](docs/BACKUPS.md), [workspace model](docs/WORKSPACES.md) and [Flutter reference comparison](docs/REFERENCE_PARITY.md). Earlier audit and migration notes are historical.

After login, app-owned text, entries, stored business values, drafts and exports use uppercase. Driver catalogues require a lowercase `driverKey` alongside their uppercase display name. Existing-database conversion is backed up and field-masked through `scripts/uppercase-business-data.cjs`; review its plan before applying it to another environment. IDs, authentication credentials and technical query keys retain their required casing.

## Local setup (Windows)

Install Node.js 20+, Android SDK 36, NDK 27.1.12297006, and JDK 17. Use the bundled Android Gradle wrapper. The debug build uses `android/app/google-services.json` for the existing `vehicle2-79fd6` Firebase test project. Use a different Firebase configuration for any separate environment.

```powershell
npm ci
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-17'
cd android
.\gradlew.bat assembleDebug
cd ..
npm start
```

With an emulator running, install `android/app/build/outputs/apk/debug/app-debug.apk` using `adb install -r`. For a development build, keep Metro running and use `adb reverse tcp:8081 tcp:8081`.

## Checks

```powershell
npm test -- --runInBand
npm exec tsc -- --noEmit
npm run lint -- --quiet
```

## Data and release notes

Business collections live under `workspaces/{uid}`. Server rules isolate users; approved administrators can select another workspace without impersonating its credentials. Legacy root records remain preserved and read-only in the app. `tripEntries` stores the vehicle trip; `loads` stores one record per From/To pair, linked by `tripId` and exact `partyId`. Transactional edits/archive/restore keep pair rows and reference summaries aligned.

Tables use 40-row server pages with prefix search across the complete matching history, date/month filters and direct vehicle/party views. Recent pages reuse memory; account/workspace/filter-scoped first-page previews persist locally. Saved previews are read-only until confirmed by the server. Amount sorting uses `tripAmount`, matching the displayed shared value. PDF/Excel exports fetch authoritative records and reject changed route identities. Missing amounts omit the PDF field; zero remains visible. Displaying a shared vehicle amount on every pair does not split or reallocate its stored total.

The following are historical migration/review tools. Review the exact target and create a current backup before applying a migration:

```powershell
.\scripts\backup-firestore.ps1
$backup = (Get-ChildItem .local-backup -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
node scripts/analyze-backup.cjs $backup
node scripts/backfill-trip-keys.cjs $backup # dry run
node scripts/backfill-trip-keys.cjs $backup --apply
.\scripts\backup-firestore.ps1
$backup = (Get-ChildItem .local-backup -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
node scripts/repair-party-summaries.cjs $backup # dry run
node scripts/repair-party-summaries.cjs $backup --apply
node scripts/backfill-party-summary-keys.cjs $backup # dry run; back up again before applying
node scripts/backfill-party-ids.cjs $backup # dry run; back up again before applying
node scripts/backfill-party-months.cjs $backup # dry run; back up again before applying
node scripts/verify-firestore-queries.cjs $backup
node scripts/check-party-page.cjs $backup
node scripts/check-trip-pages.cjs $backup
```

These scripts target `vehicle2-79fd6` explicitly and require Google Cloud CLI authentication with Firestore data access. Backups contain customer details and are ignored by Git. Current access rules and the eight business collections are documented in `docs/WORKSPACES.md`. A new Firebase project needs its own approved rules, indexes and data preparation.

Release signing reads ignored `android/release-signing.properties`. Keep its passwords and signing key outside Git. Build with `.\android\gradlew.bat -p android assembleQaLive assembleRelease bundleRelease --max-workers=2`. `qaLive` is a separate optimized test package using the dedicated test account; `qa` uses a different local-emulator entry point and must not be built together with production variants.

`scripts/test-live-workspace.cjs` requires the dedicated test credentials, refuses a non-empty starting workspace, and records owned fixtures. Run `node scripts/test-live-workspace.cjs --cleanup` after device QA; it removes only owned paths and verifies baseline collection counts. Credentials, raw backups and generated artifacts stay outside Git.
