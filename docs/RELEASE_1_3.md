# Interaction and caching update — 1 November 2026

## Concrete issues fixed

- Vehicle entry previously mounted every vehicle form inside a horizontal carousel. Scroll-frame updates changed the active index, while nested vertical scrolling and keyboard resizing competed for space. Explicit vehicle tabs and Previous/Next controls now mount only the active form. Pair keys remain stable when rows are removed.
- Suggestions fetched for restored but unfocused fields and late responses could reopen the dropdown after keyboard dismissal. Requests now require active focus, are debounced, and are invalidated on text changes, blur, keyboard hide, tab switches and form scrolling.
- The last field's absolutely positioned dropdown was clipped by its parent. A measured overlay chooses space above/below the field, respects the keyboard, and uses a bounded scrolling list. Suggestion selection suppresses validation of the incomplete prefix.
- Every keypress previously queued a full draft write while older writes could accumulate. Ordered persistence now retains only the newest pending snapshot, while preserving background/unmount flush and retry IDs.
- Table cells redrew during unrelated search/progress updates. Memoized rows and stable callbacks reduce unnecessary work. Loading progress has reserved space rather than moving the table during paging.
- Vehicle/party lists disappeared behind a loading screen on each return. Loaded lists remain visible while refreshing, with guarded asynchronous updates and memoized filtering.

## Local cache and freshness

Android activity recreation also exposed a native navigation crash. `MainActivity` now installs the navigation library's fragment restoration factory before activity creation. Fragment class names are preserved in optimized builds so that factory recognizes them. This was reproduced while changing emulator display settings.

Android's native Firestore SDK already has persistent local storage. The app now also persists a bounded suggestion cache using the existing AsyncStorage dependency. It contains at most 80 lookup results, up to 50 lightweight suggestions each. Keys include both the signed-in actor and selected workspace. A complete short-prefix result is filtered locally for subsequent keystrokes; broad results use a narrower indexed query rather than loading the whole customer database.

Suggestions are fresh for 60 seconds; after that they revalidate. On a transient network failure, previously saved suggestions up to 24 hours old may be used. Permission/authentication errors never fall back to stale results. Vehicle/party summaries reuse in-memory results for 30 seconds; pull-to-refresh bypasses that interval. Successful trip/customer mutations invalidate reference caches, including responses still in flight. Reference caches are not used for transactional writes, authoritative trip tables, pagination cursors, or exports. This is not a new offline trip-sync queue; unsaved entry drafts remain local until online submission succeeds.

## Research used

- Firebase offline persistence: https://firebase.google.com/docs/firestore/manage-data/enable-offline
- React Native list rendering and memoization: https://reactnative.dev/docs/optimizing-flatlist-configuration
- ScrollView rendering and keyboard behavior: https://reactnative.dev/docs/scrollview
- Native screen restoration: https://github.com/software-mansion/react-native-screens#android

## Verification

31 automated tests pass. ESLint error checks and TypeScript checks pass. Phone-size Android checks verified scrolling to the 30th test customer, selecting it, six-vehicle navigation and forced-close draft restoration, selected-tab visibility, and persisted account-scoped suggestion data. Android 15 activity recreation now returns safely to Home with the draft intact and no crash log. Keyboard dismissal leaves no focused field, suggestions or unwanted customer dialog. Final table paging/search and light/dark entry checks passed. Automated regression coverage includes keyboard hide, stale results, dropdown geometry, suggestion selection, draft write ordering/coalescing, cache TTL/refresh, disk hydration, eviction, actor/workspace separation, and permission-error behavior.

Actual service regression under `testuser92@gmail.com` passed create, idempotent retry, edit, archive/restore, month totals, cross-user denial and 91-row paging after the cache changes. All 175 UI fixture documents were removed, followed by creation/removal of 145 service regression fixtures. All eight test account business collections were verified empty. Real business records and Firestore rules/schema were not changed by this release.

## Performance evidence and limits

The short-prefix regression demonstrates three successive searches served by one database request; overflow cases still narrow on the server. The storage regression demonstrates 100 pending edits coalesced into the newest write behind an in-flight write. Only one vehicle form is mounted, regardless of tab count.

A warm six-tab navigation capture on Android 15 (1080×2400 emulator, optimized QA build, one run) recorded 414 frames, 38 ms median and 61 ms p95. The same emulator's native Android Settings scrolling recorded 38 ms median and 73 ms p95, with substantial missed frames in both applications. These are different flows and not an app before/after speed benchmark. Emulator timing does not establish physical-phone 60 fps performance; no percentage speedup is claimed. Raw evidence is stored locally under `outputs/qa-pair-tables/nov01`.


## Delivery

Production APK/AAB builds passed with optimization and the existing protected release signing key. Android package `com.rna.vehicle_details_v2`, version 1.3, code 4. The APK is at `C:/Users/Akhtar/Desktop/vehicle_trip/android apps apks/vehicle_trip.apk`; SHA-256 `D268F3303B77217550B969362DA5CC10C0745F13FF501F73BBAB022BBD97E752`. It has the same signing certificate as the delivered 1.2 release. An earlier APK is preserved under `Desktop/vehicle_trip/previous releases`.

The final phone-sized Android 15 check passed the dark-mode button contrast review. Temporary app storage was cleared on that QA emulator after verification; production app storage was not cleared. No physical phone was attached, so physical-device performance remains unmeasured.
