# TripTrack 1.6 — trip field grid lines

Verified 6 December 2026. Android version code 7.

- Individual and all-entry vehicle and party tables use an aligned grid in light and dark themes. Dividers run the full height of each row, including rows with multiline addresses.
- Each PDF trip section has a separate cell for Driver, Vehicle, From, and To. The cell grows with its text. A recorded amount is displayed on every associated row, and a missing amount is omitted.
- The signed Android APK uses the same release certificate as 1.5 and supports an in-place update.

All 92 automated tests passed, along with ESLint and TypeScript. Android emulator checks covered all-vehicle and individual vehicle tables, all-party and individual party tables, horizontal and vertical scrolling, paging, and row selection. Light and dark screenshots confirmed that the lines span multiline cells. A PDF exported from a selected party row was rendered and checked for all four cells, the multiline address and the visible zero amount. Testing used `testuser92@gmail.com`. All 145 synthetic documents were removed and the test app storage was cleared.

See the [1.5 release notes](RELEASE_1_5.md) for uppercase entry, data migration, and suggestion fixes.
