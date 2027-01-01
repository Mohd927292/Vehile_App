package com.rna.vehicle_details_v2

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.media.MediaRecorder
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import com.facebook.react.bridge.*
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

internal const val PHOTO_LIMIT = 5 * 1024 * 1024
internal const val AUDIO_LIMIT = 4 * 1024 * 1024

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

private fun attachment(bytes: ByteArray, mime: String) = Arguments.createMap().apply {
    putString("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
    putString("mime", mime)
}

private data class Picker(val id: String, val code: Int, val epoch: Int, val result: Promise)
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
                    val out = ByteArrayOutputStream()
                    val buffer = ByteArray(32768)
                    requireNotNull(context.contentResolver.openInputStream(uri)).use { input ->
                        while (true) {
                            check(pending.epoch == epoch.get())
                            val count = input.read(buffer)
                            if (count < 0) break
                            require(out.size() + count <= PHOTO_LIMIT)
                            out.write(buffer, 0, count)
                        }
                    }
                    val bytes = out.toByteArray()
                    val result = attachment(bytes, photoMime(bytes))
                    pending.result.resolve(if (pending.epoch == epoch.get()) result else null)
                } catch (_: Exception) {
                    pending.result.reject("FLEET_PHOTO", "Choose a JPEG or PNG up to 5 MB.")
                }
            }
        }
    }

    init {
        context.addActivityEventListener(listener)
        context.addLifecycleEventListener(this)
    }

    @ReactMethod
    fun choosePhoto(id: String, promise: Promise) {
        val current = epoch.get()
        context.runOnUiQueueThread {
            try {
                val activity = requireNotNull(context.currentActivity)
                check(!activity.isFinishing && !activity.isDestroyed && current == epoch.get() && picker == null)
                val code = 42900 + nextPicker
                nextPicker = (nextPicker + 1) % 1024
                picker = Picker(id, code, current, promise)
                // Grant read access only to the selected content URI.
                val intent = if (Build.VERSION.SDK_INT >= 33) {
                    Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
                } else {
                    Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*")
                        .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/jpeg", "image/png"))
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
                recorder.setAudioEncodingBitRate(96000)
                recorder.setMaxFileSize(AUDIO_LIMIT.toLong())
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
                require(file.length() in 32L..AUDIO_LIMIT.toLong())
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
