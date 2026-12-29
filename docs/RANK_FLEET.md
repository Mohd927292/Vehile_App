# TripTrack 2.0.1 and Rank Billing DEV 0.4.30 build 53

TripTrack stays on its existing Firebase project. The home screen displays the Rank section for an active administrator in their own workspace. Select **Vehicle repairs**, **Driver payments** or **Bills** and sign in separately with a Rank owner or administrator account that can view payments and financial totals. The Rank session is held in memory. Signing out or switching TripTrack workspaces resets access. An explicit Android download creates a user-owned copy that remains on the device.

## Using the tables

- The TripTrack trip table header offers **Rank bills** to eligible administrators. It opens a separate company view. A vehicle opens the exact vehicle string. A party opens its literal **To** destination. A calendar month uses the Rank dispatch month. Text search, arbitrary date ranges, selections and exports stay within their original table.
- A destination can serve multiple Rank parties. Use the separate Rank **Party** filter to choose the exact company key. There is no inferred link between a TripTrack party ID and a Rank party. A missing match stays empty. **Clear all** explicitly returns to the full list.
- In Rank Single Bill Entry, use the wrench or rupee button to add one repair and one driver action per new bill. A driver can also be saved with no payment. Use distinct consistent IDs for people who share a name. Historic bills can have a blank driver.
- **Repair date** and **Driver date** each start on the local day. Open either calendar to change just that entry. The bill keeps its own dispatch date. Existing entries without a date use their original dispatch day. Changing the selected day changes the entry month in that table.
- Search works alongside exact vehicle, driver, party, destination and month filters. Clear filters to see all entries. The tables show recorded values only. Deductions retain the submitted amount and type. There is no cross-app calculation.
- Hold the microphone to record and play back the voice note before submitting. A photo and a voice note are optional on each line. Use a JPEG or PNG up to 5 MiB. Use the download button beside a saved attachment for a device copy.
- Confirm uploads before uninstalling, clearing storage or moving phones. A pending upload retries on reopening, reconnecting and returning to Rank. Use the retry action in Single Bill Entry to retry a confirmed bill. Never issue a second bill for a delayed attachment. Edits before the first successful upload block automatic linking and need review.

## Data boundaries and operation

Rank DEV retains its bill documents. The Rank service accepts a new separate record against a confirmed bill ID and checks Rank permissions. TripTrack only calls the changes, list, bills and media read operations. No business records are imported into a TripTrack workspace, indexed as trips or included in its exports.

Each page of one table uses the same Rank read time. Access is checked on every request. Open tables check for changes every 45 seconds and on resume. TripTrack reuses unchanged rows in memory for up to 30 minutes while access remains valid. Refresh immediately after an administrative deletion outside the normal workflow. A bill change does not rewrite historical repair or driver entries.

TripTrack listens for trip and customer changes while active. A remote change can require a refresh before acting on selected rows or deeper pages. Refresh to see changes made directly through the database console. Archive and restore are available in the original workspace. Unsent local drafts and files saved to the phone are private to that device.

## Android release configuration

Keep the restricted Rank Firebase Authentication client key in the ignored file `android/rank-client.properties` under the property `rankAuthKey`. Configure it for the application ID and release signing certificate with access to Identity Toolkit and Secure Token only. Leave the TripTrack Google services configuration in place. Without a matching client key and signer Rank login will be unavailable. Keep signing material and local properties out of version control.

Run the Jest tests with `npm test -- --runInBand`, check TypeScript with `npx tsc --noEmit` and use the signed Android release task. Check an upgrade from the prior signed application. Use synthetic records for access, comparison, account switching, missing amounts, duplicate page, destination and attachment tests. Physical microphone quality, identity authorization and live transfers require a separate device check.
