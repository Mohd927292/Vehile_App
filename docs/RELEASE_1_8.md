# TripTrack 1.8 — share a PDF when saving trips

In **Add Trip**, tap **Save & Share PDF** to save the vehicle tabs and open the Android share sheet. The searchable PDF contains the routes from that submission. Choose **Save Trips** for a regular save.

The PDF uses data returned by the save transaction, including the record already stored when a draft retries. A partial save includes the successful trips in the PDF and keeps the failed trips in the draft. If PDF generation or sharing fails, **Retry PDF** retries sharing the same batch.

Android version code 9. The signed APK installs as an update over 1.7.

All 94 automated tests passed. On Android, saving two vehicles with three routes opened the share sheet with those three rows and excluded an older trip in the same account. The exported PDF preserved the multiline route and searchable text. Dismissing the chooser retained the saved trips, and an incomplete form could not share. The test account was restored to its empty baseline.
