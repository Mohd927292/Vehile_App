# TripTrack 2.1.1 for Android and Rank Billing

Sign in to TripTrack once with your administrator account. TripTrack remembers the session between launches. On Home, open **Extra entries** for vehicle repairs, driver payments and bills. Only active administrators in their own workspace see the controls. Switch back to your own account after viewing someone else's workspace. No second sign-in is needed. Sign out before handing the phone to someone else. A revoked or expired session may require a new TripTrack sign-in.

## Adding a repair or a driver payment in TripTrack

1. Open **Add Trip** or use the pencil on an existing trip. Tap the teal **Repair** button beside **Vehicle Number** or the orange **₹ Pay** button beside **Driver Name**. You can open either panel before typing.
2. For a driver, choose advance, payment or deduction. Enter a positive amount with up to two decimal places. Each panel starts on today's date. Use its calendar to change the date independently of the other panel and the trip.
3. Optionally add a note, a JPEG or PNG receipt and a voice note. Allow microphone access when asked, then hold the microphone to record. Release and play it back before saving. Keep the combined attachments within 6 MB per trip.
4. Save the trip. Each trip holds one repair and one driver entry across all its route pairs. If you enter another vehicle with the plus button, it has its own extras. The **Add Trip** draft stays on this device until saved or cleared.
5. Use **History** to see records for the exact vehicle number or driver name. An empty field opens the directory. A check mark on **Edit Trip** identifies a saved entry. You can review it or add the other kind if missing. Check the name, date and amount before saving. Saved extras keep their original details even if the trip is later edited or archived.

TripTrack saves the trip, its new extra entries and their media together. They stay separate from the trip amount, party and vehicle exports, and Rank bills. Recording the same expense in both apps produces two records. There is no automatic matching or financial comparison.

## Using the tables

- Choose **All vehicles** or **All drivers** at the top for the complete table. Search by number or name and tap a card for its full history. Select **Browse by month** on the card for a particular month. Back returns to the list.
- Clearing a month or search inside one card keeps that vehicle or driver selected. Cards group by the exact saved number or name. Similar names stay separate. Identical names share a card, so use distinct names or identifiers for different people. Rows missing a name or number appear only in the complete table.
- The TripTrack trip table header offers **Rank bills** to eligible administrators. It opens a separate company view. A vehicle opens the exact vehicle string. A party opens its literal **To** destination. A calendar month uses the Rank dispatch month. Text search, arbitrary date ranges, selections and exports stay within their original table.
- A destination can serve multiple Rank parties. Use the separate Rank **Party** filter to choose the exact company key. There is no inferred link between a TripTrack party ID and a Rank party. A missing match stays empty. **Clear all** explicitly returns to the full list.
- In Rank Single Bill Entry, use the wrench or rupee button to add one repair and one driver action per new bill. A driver can also be saved with no payment. Historic bills can have a blank driver.
- **Repair date** and **Driver date** each start on the local day. Open either calendar to change just that entry. The bill keeps its own dispatch date. Existing entries without a date use their original dispatch day. Changing the selected day changes the entry month in that table.
- Search works alongside exact vehicle, driver, party, destination and month filters. Clear filters to see all entries in the selected table. The tables show recorded values only. Deductions retain the submitted amount and type. There is no cross-app calculation.
- Hold the microphone to record and play back the voice note before submitting. A photo and a voice note are optional on each line. Use a JPEG or PNG up to 5 MiB. Use the download button beside a saved attachment for a device copy.
- Confirm uploads before uninstalling, clearing storage or moving phones. A pending upload retries on reopening, reconnecting and returning to Rank. Use the retry action in Single Bill Entry to retry a confirmed bill. Never issue a second bill for a delayed attachment. Edits before the first successful upload block automatic linking and need review.

## Uploads and previews

On Android, Rank can finish a confirmed bill's pending fleet upload in the background. Android controls when the job runs. Open Rank again after a force stop. Keep the device signed in to the same account. Windows retries while Rank is running or when you reopen it. Check Fleet log before clearing app data or changing devices.

The download arrow opens the Android file picker. Choose a private destination. Copies you save are outside the app and remain after sign-out. When an access check fails, the open preview closes and the log clears. After access is restored, use Retry. Reopening TripTrack after the file picker preserves the table position.

## Data boundaries and operation

Rank DEV retains its bill documents. The Rank service accepts a new separate record against a confirmed bill ID and checks Rank permissions. TripTrack calls only the changes, list, bills and media read operations on Rank. No Rank records are imported into a TripTrack workspace, indexed as trips or included in its exports.

TripTrack keeps its own records in `workspaces/{ownerId}/tripExtras` and file chunks in `workspaces/{ownerId}/tripExtraMedia`. Both require the authenticated owner to be an active administrator. The app listens for TripTrack extras while the table is open and combines the two sources for display. Attachments load on demand. Back up both collections together with trips. Check backup size and document limits as photos and recordings accumulate.

Each page of one table uses the same Rank read time. Access is checked on every request. Open tables check for changes every 45 seconds and on resume. TripTrack reuses unchanged rows in memory for up to 30 minutes while access remains valid. Refresh immediately after an administrative deletion outside the normal workflow. A bill change does not rewrite historical repair or driver entries.

TripTrack listens for trip and customer changes while active. A remote change can require a refresh before acting on selected rows or deeper pages. Refresh to see changes made directly through the database console. Archive and restore are available in the original workspace. Unsent local drafts and files saved to the phone are private to that device.

## Android release configuration

Use the usual TripTrack Firebase configuration and signing certificate. The app sends the signed-in TripTrack identity to four read-only operations. The service checks session validity and active administrator membership, then verifies the configured Rank account and its current permissions. Keep the Rank account mapping on the server. Keep passwords, signing material and local properties out of the APK and source control.

Run the Jest tests with `npm test -- --runInBand`, check TypeScript with `npx tsc --noEmit` and use the signed Android release task. Check an upgrade from the prior signed application. Use synthetic records for access, comparison, account switching, missing amounts, duplicate page, destination and attachment tests. Physical microphone quality, identity authorization and live transfers require a separate device check.
