package com.rna.vehicle_details_v2

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.PorterDuff
import android.media.ExifInterface
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import com.facebook.react.bridge.*
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.roundToInt
import kotlin.math.sqrt

// Read limits for previously stored attachments. Source photos have no size filter.
internal const val PHOTO_LIMIT = 5 * 1024 * 1024
internal const val AUDIO_LIMIT = 4 * 1024 * 1024
private const val MAX_PIXELS = 4_000_000
private const val MAX_EDGE = 3200
private const val NEW_PHOTO_BYTES = 1_050_000
private const val NEW_VOICE_BYTES = 2_100_000

internal fun photoMime(data: ByteArray): String {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
    require(bounds.outWidth > 0 && bounds.outHeight > 0)
    return when (bounds.outMimeType) {
        "image/jpeg" -> {
            require(data.size >= 12 && data[data.size - 2] == 0xff.toByte() && data.last() == 0xd9.toByte())
            "image/jpeg"
        }
        "image/png" -> {
            require(data.size >= 45 && String(data, data.size - 8, 4, Charsets.US_ASCII) == "IEND")
            "image/png"
        }
        else -> error("Unsupported photo")
    }
}

// ImageDecoder applies EXIF orientation (including mirroring) and can read
// HEIF, WebP and other formats supported by this Android version.
@android.annotation.TargetApi(28)
private fun decodeModern(source: ImageDecoder.Source): Bitmap =
    ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
        val w = info.size.width
        val h = info.size.height
        val scale = minOf(1.0, MAX_EDGE.toDouble() / maxOf(w, h),
            sqrt(MAX_PIXELS.toDouble() / w / h))
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        decoder.isMutableRequired = true
        decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
        if (scale < 1.0) decoder.setTargetSize(
            (w * scale).roundToInt().coerceAtLeast(1),
            (h * scale).roundToInt().coerceAtLeast(1)
        )
    }

// Android 7 and 8 need manual subsampling and orientation.
private fun decodeLegacy(open: () -> InputStream): Bitmap {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open().use { BitmapFactory.decodeStream(it, null, options) }
    val w = options.outWidth
    val h = options.outHeight
    require(w > 0 && h > 0)
    var sample = 1
    while (maxOf(w, h) / sample > MAX_EDGE ||
        (w.toLong() / sample) * (h / sample) > MAX_PIXELS) sample *= 2
    options.inSampleSize = sample
    options.inJustDecodeBounds = false
    options.inMutable = true
    val orientation = try {
        open().use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) }
    } catch (_: Exception) { 1 }
    val bitmap = open().use { requireNotNull(BitmapFactory.decodeStream(it, null, options)) }
    val matrix = Matrix()
    when (orientation) {
        ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
        ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
        ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
        ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
        ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(270f)
        ExifInterface.ORIENTATION_TRANSPOSE -> {
            matrix.setRotate(90f)
            matrix.postScale(-1f, 1f)
        }
        ExifInterface.ORIENTATION_TRANSVERSE -> {
            matrix.setRotate(270f)
            matrix.postScale(-1f, 1f)
        }
        else -> return bitmap
    }
    val result = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    if (result !== bitmap) bitmap.recycle()
    return result
}

internal fun decodePreview(bytes: ByteArray): Bitmap? = try {
    if (Build.VERSION.SDK_INT >= 28) decodeModern(ImageDecoder.createSource(ByteBuffer.wrap(bytes)))
    else decodeLegacy { bytes.inputStream() }
} catch (_: OutOfMemoryError) {
    null
}

// Count the compressed bytes without ever buffering a multi-megabyte failed attempt.
private class PhotoOutput(limit: Int) : OutputStream() {
    val bytes = ByteArray(limit)
    var count = 0
    override fun write(value: Int) {
        if (count < bytes.size) bytes[count] = value.toByte()
        count++
    }
    override fun write(data: ByteArray, offset: Int, length: Int) {
        if (count + length <= bytes.size) data.copyInto(bytes, count, offset, offset + length)
        count += length
    }
}

private fun encodeReceipt(source: Bitmap, budget: Int, active: () -> Boolean): ByteArray {
    var image = source
    try {
        // Transparent backgrounds on digital receipts should appear as white paper.
        if (image.hasAlpha()) {
            if (!image.isMutable) {
                image = requireNotNull(source.copy(Bitmap.Config.ARGB_8888, true))
                source.recycle()
            }
            Canvas(image).drawColor(Color.WHITE, PorterDuff.Mode.DST_OVER)
        }
        val output = PhotoOutput(budget)
        var quality = 90
        while (true) {
            check(active())
            output.count = 0
            check(image.compress(Bitmap.CompressFormat.JPEG, quality, output))
            check(output.count > 0)
            if (output.count <= budget) return output.bytes.copyOf(output.count)
            // Preserve small print when just a little over budget.
            if (quality == 90 && output.count < budget * 1.35) {
                quality = 82
                continue
            }
            quality = 84
            val scale = sqrt(budget.toDouble() / output.count).coerceIn(0.25, 0.89)
            val w = (image.width * scale).toInt().coerceAtLeast(1)
            val h = (image.height * scale).toInt().coerceAtLeast(1)
            check(w < image.width || h < image.height)
            val smaller = Bitmap.createScaledBitmap(image, w, h, true)
            image.recycle()
            image = smaller
        }
    } finally {
        image.recycle()
    }
}

private fun attachment(bytes: ByteArray, mime: String) = Arguments.createMap().apply {
    putString("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
    putString("mime", mime)
}

private data class Picker(val id: String, val code: Int, val epoch: Int, val budget: Int, val result: Promise)
private class Recording(val id: String, val recorder: MediaRecorder, val file: RandomAccessFile) {
    fun dispose() {
        runCatching { recorder.release() }
        runCatching { file.close() }
    }
}

class FleetCapture(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), LifecycleEventListener {
    override fun getName() = "FleetCapture"
    private val worker = Executors.newSingleThreadExecutor()
    private val epoch = AtomicInteger()
    private var nextPicker = 0
    private var picker: Picker? = null // UI thread
    private var recording: Recording? = null // worker thread
    @Volatile private var paused = false

    private fun importPhoto(uri: Uri, pending: Picker): WritableMap {
        val resolver = context.contentResolver
        fun active() = pending.epoch == epoch.get()
        fun open() = requireNotNull(resolver.openInputStream(uri))
        val budget = pending.budget
        // A provider may give no length or an inaccurate filename/MIME. Only
        // retain original bytes if the entire stream fits and is a valid JPEG/PNG.
        val input = ByteArray(budget + 1)
        var length = 0
        open().use { stream ->
            while (length < input.size) {
                check(active())
                val count = stream.read(input, length, input.size - length)
                if (count < 0) break
                check(count > 0)
                length += count
            }
        }
        check(active())
        val bytes = if (length <= budget) input.copyOf(length) else null
        val image = if (bytes != null) {
            requireNotNull(decodePreview(bytes))
        } else if (Build.VERSION.SDK_INT >= 28) {
            decodeModern(ImageDecoder.createSource(resolver, uri))
        } else {
            decodeLegacy(::open)
        }
        val type = bytes?.let { runCatching { photoMime(it) }.getOrNull() }
        if (bytes != null && type != null) {
            image.recycle()
            return attachment(bytes, type)
        }
        return attachment(encodeReceipt(image, budget, ::active), "image/jpeg")
    }

    private val listener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            val pending = picker ?: return
            if (pending.code != requestCode) return
            picker = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri?.scheme != "content" ||
                uri.authority.isNullOrBlank() || pending.epoch != epoch.get()) {
                pending.result.resolve(null)
                return
            }
            worker.execute {
                try {
                    val result = importPhoto(uri, pending)
                    pending.result.resolve(if (pending.epoch == epoch.get()) result else null)
                } catch (_: OutOfMemoryError) {
                    pending.result.reject("FLEET_PHOTO", "Free some memory and choose the photo again.")
                } catch (_: Exception) {
                    pending.result.reject("FLEET_PHOTO", "This phone could not read the image. Try another copy.")
                }
            }
        }
    }

    init {
        context.addActivityEventListener(listener)
        context.addLifecycleEventListener(this)
    }

    @ReactMethod
    fun choosePhoto(id: String, budget: Int, promise: Promise) {
        val current = epoch.get()
        context.runOnUiQueueThread {
            try {
                val activity = requireNotNull(context.currentActivity)
                check(!activity.isFinishing && !activity.isDestroyed && current == epoch.get() && picker == null)
                val code = 42900 + nextPicker
                nextPicker = (nextPicker + 1) % 1024
                require(budget in 1..NEW_PHOTO_BYTES)
                picker = Picker(id, code, current, budget, promise)
                // Grant read access only to the selected content URI.
                val intent = if (Build.VERSION.SDK_INT >= 33) {
                    Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
                } else {
                    Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*")
                }
                activity.startActivityForResult(intent, code)
            } catch (_: Exception) {
                if (picker?.result === promise) picker = null
                promise.reject("FLEET_PICKER", "Cannot open the photo picker.")
            }
        }
    }

    @Suppress("DEPRECATION")
    @ReactMethod
    fun startVoice(id: String, promise: Promise) {
        val current = epoch.get()
        worker.execute {
            var started: Recording? = null
            try {
                check(current == epoch.get() && !paused && recording == null)
                check(context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                val file = File.createTempFile("trip-note-", ".m4a", context.cacheDir)
                val handle = try { RandomAccessFile(file, "rw") } finally { file.delete() }
                // Only this open descriptor holds the note. No file survives a crash.
                val recorder = try {
                    if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else MediaRecorder()
                } catch (error: Exception) {
                    handle.close()
                    throw error
                }
                started = Recording(id, recorder, handle)
                recorder.setAudioSource(MediaRecorder.AudioSource.MIC)
                recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                recorder.setAudioChannels(1)
                recorder.setAudioSamplingRate(44100)
                // Mono speech. Leave room for both full notes and both receipts.
                recorder.setAudioEncodingBitRate(64000)
                recorder.setMaxFileSize(NEW_VOICE_BYTES.toLong())
                recorder.setMaxDuration(245000)
                recorder.setOutputFile(handle.fd)
                recorder.prepare()
                check(current == epoch.get() && !paused)
                recorder.start()
                recording = started
                promise.resolve(null)
            } catch (_: Exception) {
                started?.dispose()
                promise.reject("FLEET_MIC", "Cannot start the microphone.")
            }
        }
    }

    @ReactMethod
    fun stopVoice(id: String, promise: Promise) {
        val current = epoch.get()
        worker.execute {
            val active = recording
            if (active == null || active.id != id) {
                promise.resolve(null)
                return@execute
            }
            recording = null
            try {
                active.recorder.stop()
                val file = active.file
                require(file.length() in 32L..NEW_VOICE_BYTES.toLong())
                file.seek(0L)
                val bytes = ByteArray(file.length().toInt())
                file.readFully(bytes)
                require(String(bytes, 4, 4, Charsets.US_ASCII) == "ftyp")
                val result = attachment(bytes, "audio/mp4")
                promise.resolve(if (current == epoch.get()) result else null)
            } catch (_: Exception) {
                promise.reject("FLEET_RECORD", "Hold to record for at least one second.")
            } finally {
                active.dispose()
            }
        }
    }

    private fun discard(id: String?) {
        if (worker.isShutdown) return
        worker.execute {
            val active = recording
            if (active != null && (id == null || active.id == id)) {
                recording = null
                active.dispose()
            }
        }
    }

    private fun cancelPicker(id: String?) {
        context.runOnUiQueueThread {
            val pending = picker
            if (pending != null && (id == null || pending.id == id)) {
                picker = null
                pending.result.resolve(null)
            }
        }
    }

    @ReactMethod
    fun cancel(id: String) {
        cancelPicker(id)
        discard(id)
    }

    fun resetCapture() {
        epoch.incrementAndGet()
        cancelPicker(null)
        discard(null)
    }

    override fun onHostResume() { paused = false }
    override fun onHostPause() {
        paused = true
        discard(null)
    }
    override fun onHostDestroy() { resetCapture() }
    override fun invalidate() {
        resetCapture()
        context.removeActivityEventListener(listener)
        context.removeLifecycleEventListener(this)
        worker.shutdown()
        super.invalidate()
    }
}
