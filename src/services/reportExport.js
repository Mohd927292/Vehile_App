import RNFS from 'react-native-fs';
import { NativeModules, Platform } from 'react-native';
import Share from 'react-native-share';
import { generatePDF } from 'react-native-html-to-pdf';
import { writeWrappedWorkbook } from '../utils/spreadsheetWorkbook';
import { excelLayout, excelRows, reportHtml } from '../utils/tripReport';
import { uppercaseText } from '../utils/uppercase';

export async function exportTripReport(rows, title, format) {
  if (!rows.length) throw new Error('NO MATCHING ENTRIES TO EXPORT.');
  const filename = `TRIPTRACK_${uppercaseText(title)
    .replace(/[^a-z0-9_-]/gi, '_')
    .slice(0, 60)}_${Date.now()}`;
  let filePath;
  if (format === 'pdf') {
    let fonts;
    if (Platform.OS === 'android') {
      const [regular, bold] = await Promise.all([
        RNFS.readFileAssets('report-fonts/NotoSans-Regular.ttf', 'base64'),
        RNFS.readFileAssets('report-fonts/NotoSans-Bold.ttf', 'base64'),
      ]);
      fonts = { regular, bold };
    }
    const result = await generatePDF({
      html: reportHtml(rows, title, fonts),
      fileName: filename,
      width: 595,
      height: 842,
      padding: 20,
    });
    filePath = result.filePath;
    if (!filePath) throw new Error('PDF GENERATION DID NOT RETURN A FILE.');
    if (Platform.OS === 'android') {
      await NativeModules.ReportPdf.groupText(filePath.replace(/^file:\/\//, ''));
    }
    // Android sharing grants access only to the app cache, not external files.
    const sharedPath = `${RNFS.CachesDirectoryPath}/${filename}.pdf`;
    if (filePath.replace(/^file:\/\//, '') !== sharedPath) {
      await RNFS.copyFile(filePath, sharedPath);
      await RNFS.unlink(filePath).catch(() => {});
      filePath = sharedPath;
    }
  } else {
    const XLSX = require('xlsx');
    const data = excelRows(rows);
    const sheet = XLSX.utils.json_to_sheet(data);
    const layout = excelLayout(data);
    sheet['!cols'] = layout.columns;
    sheet['!rows'] = layout.rows;
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'TRIP RECORDS');
    filePath = `${RNFS.CachesDirectoryPath}/${filename}.xlsx`;
    await RNFS.writeFile(filePath, writeWrappedWorkbook(XLSX, book), 'base64');
  }
  // Keep shared files long enough for the receiving app to read them.
  const files = await RNFS.readDir(RNFS.CachesDirectoryPath);
  await Promise.all(
    files
      .filter(
        file =>
          (file.name.startsWith('TripTrack_') ||
            file.name.startsWith('TRIPTRACK_')) &&
          file.mtime &&
          Date.now() - new Date(file.mtime).getTime() > 7 * 86400000,
      )
      .map(file => RNFS.unlink(file.path).catch(() => {})),
  );
  await Share.open({
    title: uppercaseText(title),
    url: `file://${filePath.replace(/^file:\/\//, '')}`,
    type:
      format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    failOnCancel: false,
  });
  return filePath;
}
