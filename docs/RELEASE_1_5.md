# TripTrack 1.5 — uppercase text and stable suggestions

Verified 3 November 2026. Android version code 6.

## What changed

All app-owned text after login is uppercase: labels, buttons, alerts, existing record display, suggestions, typed/pasted values, customer fields, restored drafts, tables and PDF/Excel output. The login form retains normal password handling. Shared text/input wrappers enforce the rule without changing identifiers, callbacks, financial values or lowercase query keys. The app-owned calendar also uses uppercase day, month, year and action labels, with quick month/year selection.

Business write normalization covers trip creation, editing, archiving/restoring, pair records, customer details and lookup summaries. Driver catalogues now use a separate lowercase `driverKey` while storing uppercase `driverName`. Existing origin and driver IDs are reused when display casing changes; party IDs remain exact. This prevents capitalization from splitting an existing reference into another record.

The repeated white-flash causes were addressed at the application and suggestion layers. One ThemeProvider now remains mounted across authentication/access transitions. Theme loading finishes before normal navigation is shown, and loading/root/navigation/native card backgrounds use the selected theme. Rapid theme preference writes are ordered. The suggestion Portal stays mounted while its input is focused; matching suggestions remain visible through typing/revalidation, nonmatching results disappear immediately, and unchanged measurements do not trigger another state update.

## Existing data and backup review

Before conversion, a full local backup captured 73 collections. A field-masked, update-time-guarded migration normalized 1,231 workspace documents. A second full backup was compared against the first: all 3,312 documents retained their identities, counts and financial fields, and the complete before/after field difference matched the planned capitalization changes. All 596 legacy-root/staff documents were preserved. No authentication addresses, passwords, IDs or role values were capitalized.

The private backup and verification files are under ignored `.local-backup/workspaces-20261103-011213` and `.local-backup/workspaces-20261103-025330`. The repeatable script is `scripts/uppercase-business-data.cjs`: passing `--backup=<fresh backup directory>` produces a plan; `--apply` writes only the planned fields, and `--verify` rechecks them without writing. Resource IDs containing literal percent signs are encoded correctly for verification reads.

## Checks and Android review

92 automated tests across 22 suites pass, along with ESLint error checks and TypeScript. Coverage includes uppercase typed/pasted/legacy values, nested text, callback/ID preservation, business writes, origin/driver identity reuse, report escaping/amount semantics, custom calendar selection/cancellation, theme hydration/rapid toggles and retaining the same suggestion Portal through typing.

Live checks used only `testuser92@gmail.com`. The lifecycle suite passed creation, retry without duplication, editing, archive/restore, exact party rows, cross-user denial, month totals, search and 91-row paging. A further mixed-case edit was read back as uppercase and reused one existing driver identity. Fixture creation and cleanup use small batches to stay within indexed-write request limits.

Native Android 15 checks opened the unchanged login form, uppercase entry screen/tabs, lowercase typing converted to uppercase, driver suggestions through `TE` → `TES`, keyboard dismissal, the uppercase calendar/month/year selectors, date confirmation, universal tables and party list. Matching suggestions stayed visible in the captured typing states and disappeared with the keyboard. Dark-theme screen surfaces remained consistent in those checks. Evidence is stored locally under the task workspace's `outputs/qa-pair-tables/release15`.

Native PDF/Excel exports are reopened independently to check uppercase output and retained multiline/amount behavior. The release retains version 1.4's omitted missing Amount fields, visible zero values and repeated recorded amounts. The Desktop review and delivery record contain the final export and cleanup outcomes.

## Scope and delivery

Android's keyboard and external share/print applications control their own wording. Authentication secrets and internal keys retain their required casing. The native review supports the tested flows; physical-phone frame performance and OEM keyboard variations remain unmeasured.

The signed APK/AAB build passes with the existing protected signing certificate. Version 1.5 replaces `Desktop/vehicle_trip/android apps apks/vehicle_trip.apk`; the previous APK is preserved under `previous releases`. Source and checksums are recorded with the Desktop delivery.

Final native export verification: PDF contained 40 rows on 14 pages, with all extracted text uppercase, two repeated 1,250 values and exactly 38 Amount labels. Excel contained 40 uppercase header/value rows with two repeated amounts and two blanks. A native customer form submitted lowercase input that was verified uppercase in Firestore. All 146 owned test documents were removed; all eight test business collections returned to empty, and the separate QA package storage was cleared. The crash buffer contained UI-automation registration errors from overlapping capture attempts, with no app stack trace.

Delivered APK SHA-256: `78EAE361BFCB8559A5457638CA1657C0404547B2AB1EB25AC6FB1468D1C47BB6`. Signing certificate SHA-256: `98247fac84e184c4dbf4d0810f9166e013b976e6a1a5f10d2d11e93b9db8e247`, matching the previous release.
