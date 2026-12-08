# TripTrack 1.7 — searchable PDF reports

Android version code 8.

TripTrack places the page number at the upper left and embeds static Noto Sans regular and bold fonts in the Android print template. The existing trip cards, grid lines, amounts and multiline fields use the same report data.

Before sharing, the Android exporter groups horizontal text drawn in separate pieces into a single PDF text operation for each compatible run. It uses the embedded font widths and the original spacing from the print engine, including runs where one piece represents several letters. This lets viewers recognize the words when searching or copying.

A nine-page report reproduced the issue. PDFium found 9 of 19 occurrences of a route. Keeping the right-aligned page number and changing the font still produced 9 matches. Moving the page number to the upper left with the embedded fonts produced all 19. Google Drive's Android PDF viewer also displayed 19 matches when it opened the rebuilt file locally.

Verification included comparing the text of each of the nine pages against the original and checking 62 queries page by page. The phrase occurred twice within one trip. Search counts occurrences, including a match inside a longer route description.

On 8 December 2026 the optimized Android build exported a separate 91-entry, 31-page report. PDFium, MuPDF and pypdf agreed on every page for five repeated queries. All 46 route selections copied with their original spaces. Page text and rendering were checked against the export before text grouping. The test account returned to its original empty state after removal of 145 synthetic documents. The automated suite passed all 93 tests.

The font files are from the [Noto Fonts project](https://github.com/notofonts/noto-fonts/tree/ffebf8c1ee449e544955a7e813c54f9b73848eac/hinted/ttf/NotoSans). Their SIL Open Font License is included in the Android assets.
