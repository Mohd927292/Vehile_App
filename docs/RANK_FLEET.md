# TripTrack 1.9 and Rank Billing DEV

TripTrack stays on its existing Firebase project. The home screen displays the Rank section for an active administrator in their own workspace. Select **Vehicle repairs**, **Driver payments**, **Overview** or **Bills** and sign in separately with a Rank owner or administrator account that can view payments and financial totals. The Rank session is held in memory. Signing out or switching TripTrack workspaces resets access. An explicit Android download creates a user-owned copy that remains on the device.

## Using the tables

- The TripTrack trip table header offers **Rank bills** to eligible administrators. It opens a separate company view. A vehicle opens the exact vehicle string. A party opens its literal **To** destination. A calendar month uses the Rank dispatch month. Text search, arbitrary date ranges, selections and exports stay within their original table.
- A destination can serve multiple Rank parties. Use the separate Rank **Party** filter to choose the exact company key. There is no inferred link between a TripTrack party ID and a Rank party. A missing match stays empty. **Clear all** explicitly returns to the full list.
- In Rank Single Bill Entry, use the wrench or rupee button to add one repair and one driver action per new bill. A driver can also be saved with no payment. Use distinct consistent IDs for people who share a name. Historic bills can have a blank driver.
- The default cost views cover all months and all vehicles or drivers. Search and exact filters update the table total. A payment records additional money paid. Avoid entering an earlier advance a second time as part of a payment. Deductions reduce the driver total once.
- Overview compares bill face values and recorded costs by dispatch month. It also displays active outstanding and the face value of paid bills. The result excludes other expenses and does not measure profit or collected cash.

## Data boundaries and operation

Rank DEV retains its bill documents. The Rank service accepts a new separate record against a confirmed bill ID and checks Rank permissions. TripTrack only calls the list, bills and media read operations. No business records are imported into a TripTrack workspace, indexed as trips or included in its exports.

Each page uses the same Rank read time. Access is checked on every request. The app withholds totals for a failed or inconsistent load. Refresh to renew an expired snapshot. Bills load only on demand. A manual refresh, reopening the view or returning to the foreground fetches updates. There is no continuous background feed.

## Android release configuration

Keep the restricted Rank Firebase Authentication client key in the ignored file `android/rank-client.properties` under the property `rankAuthKey`. Configure it for the application ID and release signing certificate with access to Identity Toolkit and Secure Token only. Leave the TripTrack Google services configuration in place. Without a matching client key and signer Rank login will be unavailable. Keep signing material and local properties out of version control.

Run the Jest tests with `npm test -- --runInBand`, check TypeScript with `npx tsc --noEmit` and use the signed Android release task. Check an upgrade from the prior signed application. Use synthetic records for access, comparison, account switching, missing amounts, duplicate page, destination and attachment tests. Physical microphone quality, identity authorization and live transfers require a separate device check.
