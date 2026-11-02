# TripTrack 1.4 — table loading, reports and screen review

Release verification: 1–2 November 2026. Android version code 5.

## Changes

- Tables stay mounted during refresh. Returning from an edit screen preserves the current page, vertical scroll and horizontal column position. Five recent pages are retained in memory for 30 seconds; explicit refresh bypasses freshness.
- Up to twelve first-page previews, forty rows each, persist locally for up to 24 hours. Keys include actor, workspace and every filter. Previews are clearly marked and read-only until confirmed by the server. Permission errors remove them; old requests cannot restore another query's data. Mutations invalidate previews and restart the cursor chain.
- Shared amounts display their recorded vehicle total on every pair. Missing amounts omit the complete PDF Amount block; zero remains visible. Excel uses one numeric amount column, with blank missing cells. Stored totals and allocation semantics are unchanged.
- Amount sorting uses `tripAmount`, the field shown for shared rows. Ten additional composite indexes were created and verified READY; existing indexes were retained. A read-only audit found this field on all 1,233 current load records, so no data migration was needed.
- Selected exports fetch exact IDs from the server and check route identity. If another device reused a pair ID after editing its route, export asks the user to refresh and reselect. Current amount values are allowed. Large Excel layout calculation uses iteration instead of passing every row as function arguments.
- Vehicle, party, customer, month and archive screens retain content while refreshing and reject stale results. Month history starts with the already-loaded summary. Empty lists can refresh. Customer and login submissions use immediate duplicate-request guards.
- Edit Trip has explicit failed-load/retry states, stable route input keys and full-width From/To fields. Native review also fixed its wrapped back label, system status-bar contrast, safe-area spacing and the selected-export preparation count. Offline table errors now use plain language.

## Verification

75 automated tests in 17 suites pass. ESLint error checks and TypeScript checks pass. Regression cases include table return/page reuse, offline preview, permission denial, cache hydration and mutation races, workspace separation, selected export identity, amount sorting, PDF amount omission, zero values, 150,000-row Excel sizing, failed edit loading and route removal.

Live tests used only `testuser92@gmail.com`. The fixture lifecycle passed create, retry without duplication, edit, archive/restore, month counts, cross-user denial, search and 91-row pagination. Twelve further live amount-sort queries passed across ascending/descending, vehicle, party and search combinations after the new indexes became ready. Native restore returned the full 91 pair rows.

Native Android 15 review used an optimized separate QA package at 1080×2400. The following routes and interactions were opened and checked:

| Step | Screen or flow | Observed result |
| --- | --- | --- |
| 1 | Login, registration form, sign-out/sign-in | Layout and empty-field validation passed. No extra authentication account was created. |
| 2 | Home, light/dark themes | Six destinations, account identity, theme toggle and sign-out worked. |
| 3 | Vehicles, direct vehicle table and month history | Direct table opened; October showed the single expected pair; month counts and navigation matched fixtures. |
| 4 | Parties, direct party table, month history and universal table | QA Beta showed only Beta destinations; universal tables showed both parties. |
| 5 | Table paging, scrolling and return from Edit Trip | Page 2 and visible rows 45–53 were preserved, including horizontal position. Search and empty date-range filtering worked. |
| 6 | Table Amount sort | Final native build placed repeated 1,250 values before zeros. All supporting live queries passed. |
| 7 | Customers, Add Customer, menu and Edit Customer | Required-name validation, menu navigation and saving an existing QA customer passed. |
| 8 | Add Trip and unsaved multi-vehicle draft | A second vehicle tab and its typed value survived force-stop/reopen. Light/dark controls remained readable. |
| 9 | Edit Trip | Existing multiline route values, separate pairs, date/amount fields and final chevron header rendered correctly. Automated failed-load and route-removal cases passed. |
| 10 | Archive and Restore | Empty/populated states opened; an owned fixture restored successfully and disappeared from the archive. |
| 11 | PDF and Excel | Both native share sheets opened. Export files were independently reopened and inspected. |
| 12 | Cached table and network recovery | Saved rows remained visible offline, with mutation/export controls disabled; refresh restored confirmed online data. |

Native PDF evidence: 40 rows, 14 pages, exactly 38 Amount labels; the two absent amounts had no field, both repeated 1,250 amounts appeared, and all 36 zeros remained. Rendered pages 1, 5 and 6 were visually inspected. The native Excel file contained 40 rows, two 1,250 amounts, two blanks, 36 zeros and preserved explicit newlines.

Current screenshots/XML and native export evidence are stored locally under `outputs/qa-pair-tables/release14` in the Codex task workspace. Source findings and remaining coverage limits are in `SCREEN_REVIEW_1_4.md`. Credentials and raw business data are excluded from Git.

## Performance and coverage limits

The cache regression proves that returning to a recent page or revisiting it does not issue another database request. Native screenshots prove that a saved view is visible during refresh/offline and that returning from Edit Trip preserves page and scroll. This release does not claim a measured percentage speedup or physical-phone 60 fps performance. The software emulator also exhibited Android System UI startup stalls; app crash-buffer checks were empty.

Cold reads still depend on the connection. Customer directories are fetched before local filtering, although rendering is virtualized. Search uses indexed prefixes, not fuzzy substrings. Offline previews are not an offline write queue. Administrator switching has automated/source coverage; no live administrator sign-in was used during this test-account-only pass. TalkBack, large fonts and OEM keyboard variations need separate device coverage. This is a verified release for the tested flows, not a claim that every possible defect is eliminated.

## Design and performance references

- [React Native performance guidance](https://reactnative.dev/docs/performance.html)
- [FlatList rendering configuration](https://reactnative.dev/docs/optimizing-flatlist-configuration)
- [React Navigation screen lifecycle](https://reactnavigation.org/docs/navigation-lifecycle/)
- [Firestore offline persistence](https://firebase.google.com/docs/firestore/manage-data/enable-offline)

## Delivery record

The signed APK and AAB build successfully with the protected existing signing key. APK installation package: `com.rna.vehicle_details_v2`. The delivery checksum, fixture cleanup result and final source revision are recorded with the Desktop package after final verification.

Final delivery: `C:/Users/Akhtar/Desktop/vehicle_trip/android apps apks/vehicle_trip.apk`; SHA-256 `42C3FCF3B0AA7B48A16F0D23DDBF409EC1A0887607D1680A7693112A0F346D2C`. Signing certificate SHA-256: `98247fac84e184c4dbf4d0810f9166e013b976e6a1a5f10d2d11e93b9db8e247`, matching 1.3. The previous APK is preserved as `previous releases/vehicle_trip_before_1_4_20261102.apk`.

Cleanup removed all 145 owned live fixture documents and verified all eight test-account business collections empty. The separate QA package storage was cleared to remove drafts/caches; production app storage was not cleared. Cleanup commits are now capped at 20 documents because indexed deletes can exceed the request-size limit before the document-count limit. Real business records and Firestore rules were unchanged by this release.
