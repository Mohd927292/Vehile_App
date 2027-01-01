package com.rna.vehicle_details_v2

import android.system.Os
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.contentstream.operator.Operator
import com.tom_roush.pdfbox.cos.*
import com.tom_roush.pdfbox.pdfparser.PDFStreamParser
import com.tom_roush.pdfbox.pdfwriter.ContentStreamWriter
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.common.PDStream
import com.tom_roush.pdfbox.pdmodel.font.PDType0Font
import java.io.File

class ReportPdfPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(ReportPdfModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}

class ReportPdfModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    override fun getName() = "ReportPdf"

    @ReactMethod
    fun groupText(path: String, promise: Promise) {
        try {
            val file = File(path).canonicalFile
            require(file.parentFile == context.cacheDir.canonicalFile && file.extension == "pdf")
            PDFBoxResourceLoader.init(context)
            val temp = File.createTempFile("report-text-", ".pdf", file.parentFile)
            try {
                PDDocument.load(file).use { document ->
                    document.pages.forEach { groupPageText(document, it) }
                    document.save(temp)
                }
                Os.rename(temp.path, file.path)
            } finally {
                temp.delete()
            }
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("PDF_TEXT_ERROR", "Could not prepare searchable PDF text.", e)
        }
    }
}

// Skia positions each glyph using Td + Tj. PDFium can misclassify these
// independent objects as a vertical column. A single TJ preserves their
// original coordinates but identifies the entire horizontal run as text.
private fun groupPageText(document: PDDocument, page: PDPage) {
    val parser = PDFStreamParser(page)
    parser.parse()
    val tokens = parser.tokens
    fun op(at: Int) = (tokens.getOrNull(at) as? Operator)?.name
    fun number(at: Int) = (tokens.getOrNull(at) as? COSNumber)?.floatValue()
    fun text(at: Int) = (tokens.getOrNull(at) as? COSString)?.takeIf {
        it.bytes.isNotEmpty() && it.bytes.size % 2 == 0 && op(at + 1) == "Tj"
    }
    val output = ArrayList<Any>(tokens.size)
    var font: PDType0Font? = null
    var size = 0f
    var i = 0
    while (i < tokens.size) {
        if (op(i) == "BT") font = null
        if (op(i) == "Tf") {
            font = (tokens.getOrNull(i - 2) as? COSName)?.let { page.resources.getFont(it) as? PDType0Font }
            size = number(i - 1) ?: 0f
        }
        val first = text(i)
        // Only rewrite the complete, simple horizontal run emitted by this
        // report renderer. Copy other encodings and shaping operators verbatim.
        if (first != null && op(i - 1) == "Tm" && font != null && size > 0 &&
            font.cosObject.getNameAsString(COSName.ENCODING) == "Identity-H") {
            val run = COSArray()
            var current: COSString = first
            run.add(first)
            var end = i + 2
            while (number(end) != null && number(end + 1) == 0f && op(end + 2) == "Td") {
                val next = text(end + 3) ?: break
                val codes = current.bytes.inputStream()
                var width = 0f
                while (codes.available() > 0) width += font.getWidth(font.readCode(codes))
                val adjustment = width - number(end)!! * 1000f / size
                run.add(COSFloat(adjustment))
                run.add(next)
                current = next
                end += 5
            }
            if (run.size() > 1 && op(end) == "ET") {
                output.add(run)
                output.add(Operator.getOperator("TJ"))
                i = end
                continue
            }
        }
        output.add(tokens[i++])
    }
    if (output.size == tokens.size) return
    val stream = PDStream(document)
    stream.createOutputStream(COSName.FLATE_DECODE).use { ContentStreamWriter(it).writeTokens(output) }
    page.setContents(stream)
}
