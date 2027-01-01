package com.rna.vehicle_details_v2

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaPlayer
import android.util.Base64
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.Button
import android.widget.SeekBar
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

class FleetPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> {
        val capture = FleetCapture(context)
        return listOf(FleetFiles(context, capture), capture, TripUpdates(context))
    }
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}

private const val LIMIT = 5 * 1024 * 1024
private const val ENDPOINT = "https://rank-fleet-api-909048811451.asia-south1.run.app/trip/media"

private data class Download(val bytes: ByteArray, val epoch: Int, val promise: Promise, val code: Int)
internal class AccessChanged : Exception()

private fun digest(algorithm: String, bytes: ByteArray) =
    MessageDigest.getInstance(algorithm).digest(bytes).joinToString("") { "%02x".format(it) }

class FleetFiles(private val context: ReactApplicationContext, private val capture: FleetCapture) :
    ReactContextBaseJavaModule(context), LifecycleEventListener {
    override fun getName() = "FleetFiles"
    private val worker = Executors.newSingleThreadExecutor()
    private val images = Executors.newSingleThreadExecutor()
    private val epoch = AtomicInteger(0)
    private var dialog: AlertDialog? = null
    private val voice = FleetVoice(context)
    private var save: Download? = null
    private var nextSave = 0
    private val listener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            val transfer = save ?: return
            if (requestCode != transfer.code) return
            save = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri?.scheme != "content" ||
                uri.authority.isNullOrBlank() || epoch.get() != transfer.epoch) {
                transfer.promise.reject("FLEET_CANCELLED", "Download cancelled.")
                return
            }
            worker.execute {
                try {
                    check(epoch.get() == transfer.epoch)
                    requireNotNull(context.contentResolver.openOutputStream(uri, "w")).use { output ->
                        var offset = 0
                        while (offset < transfer.bytes.size) {
                            check(epoch.get() == transfer.epoch)
                            val count = minOf(65536, transfer.bytes.size - offset)
                            output.write(transfer.bytes, offset, count)
                            offset += count
                        }
                        output.flush()
                    }
                    check(epoch.get() == transfer.epoch)
                    transfer.promise.resolve(null)
                } catch (_: Exception) {
                    transfer.promise.reject("FLEET_SAVE", "Could not save this file.")
                }
            }
        }
    }
    init {
        context.addActivityEventListener(listener)
        context.addLifecycleEventListener(this)
    }

    @ReactMethod
    fun reset() {
        epoch.incrementAndGet()
        capture.resetCapture()
        voice.clear()
        context.runOnUiQueueThread {
            dialog?.dismiss()
            save?.promise?.reject("FLEET_CANCELLED", "Session closed.")
            save = null
        }
    }

    @ReactMethod
    fun open(token: String, billId: String, kind: String, media: String, download: Boolean, promise: Promise) {
        present(media, download, "RANK_${kind.uppercase()}", promise) {
            fetch(token, JSONObject().put("billId", billId).put("kind", kind).put("media", media))
        }
    }

    @ReactMethod
    fun openLocal(base64: String, mime: String, media: String, download: Boolean, promise: Promise) {
        present(media, download, if (media == "audio") "TRIP_VOICE" else "TRIP_RECEIPT", promise) {
            decodeLocal(base64, mime, media)
        }
    }

    private fun decodeLocal(base64: String, mime: String, media: String): Pair<ByteArray, String> {
        val limit = if (media == "audio") AUDIO_LIMIT else PHOTO_LIMIT
        require(base64.length in 1..(4 * ((limit + 2) / 3)))
        val bytes = Base64.decode(base64, Base64.NO_WRAP)
        require(bytes.size in 1..limit)
        if (media == "photo") {
            require(photoMime(bytes) == mime)
        } else {
            require(mime == "audio/mp4" && bytes.size >= 32 &&
                String(bytes, 4, 4, Charsets.US_ASCII) == "ftyp")
        }
        return bytes to mime
    }

    @ReactMethod
    fun thumbnailLocal(data: String, mime: String, promise: Promise) {
        thumbnail(promise) { decodeLocal(data, mime, "photo").first }
    }

    @ReactMethod
    fun thumbnailRank(token: String, billId: String, kind: String, promise: Promise) {
        thumbnail(promise) {
            val (bytes, mime) = fetch(token, JSONObject().put("billId", billId)
                .put("kind", kind).put("media", "photo"))
            require(mime == "image/jpeg" || mime == "image/png")
            bytes
        }
    }

    // Only a small thumbnail crosses back into the table. Keep it out of
    // public storage, and never queue previews ahead of an explicit tap.
    private fun thumbnail(promise: Promise, source: () -> ByteArray) {
        val current = epoch.get()
        images.execute {
            try {
                check(current == epoch.get())
                val bitmap = requireNotNull(decodePreview(source()))
                try {
                    check(current == epoch.get())
                    val scale = minOf(1.0, 192.0 / maxOf(bitmap.width, bitmap.height))
                    val tiny = Bitmap.createScaledBitmap(bitmap, maxOf(1, (scale * bitmap.width).toInt()),
                        maxOf(1, (scale * bitmap.height).toInt()), true)
                    try {
                        val output = ByteArrayOutputStream()
                        check(tiny.compress(Bitmap.CompressFormat.JPEG, 80, output))
                        check(current == epoch.get())
                        promise.resolve("data:image/jpeg;base64," +
                            Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP))
                    } finally {
                        if (tiny !== bitmap) tiny.recycle()
                    }
                } finally {
                    bitmap.recycle()
                }
            } catch (_: AccessChanged) {
                promise.reject("FLEET_DENIED", "Rank access changed.")
            } catch (_: Exception) {
                promise.reject("FLEET_PREVIEW", "Preview unavailable.")
            }
        }
    }

    @ReactMethod
    fun playRank(id: String, token: String, billId: String, kind: String, promise: Promise) {
        voice.play(id, promise) {
            val (bytes, type) = fetch(token, JSONObject().put("billId", billId).put("kind", kind).put("media", "audio"))
            require(type == "audio/mp4")
            preparePlayer(bytes)
        }
    }

    @ReactMethod
    fun playLocal(id: String, base64: String, mime: String, promise: Promise) {
        voice.play(id, promise) {
            preparePlayer(decodeLocal(base64, mime, "audio").first)
        }
    }

    @ReactMethod
    fun controlVoice(id: String, action: String, position: Double, promise: Promise) {
        voice.control(id, action, position, promise)
    }

    private fun present(media: String, download: Boolean, prefix: String, promise: Promise,
                        source: () -> Pair<ByteArray, String>) {
        val current = epoch.get()
        worker.execute {
            try {
                check(current == epoch.get())
                require(media == "photo" || media == "audio")
                val (bytes, mime) = source()
                val extension = when (mime) {
                    "image/jpeg" -> "jpg"
                    "image/png" -> "png"
                    "audio/mp4" -> "m4a"
                    else -> error("Unsupported type")
                }
                check((media == "audio") == (extension == "m4a"))
                check(current == epoch.get())
                val photo = if (!download && media == "photo") {
                    requireNotNull(decodePreview(bytes))
                } else null
                val player = if (!download && media == "audio") preparePlayer(bytes) else null
                context.runOnUiQueueThread {
                    try {
                        val activity = requireNotNull(context.currentActivity)
                        check(!activity.isFinishing && !activity.isDestroyed && current == epoch.get() && save == null)
                        if (download) {
                            // A picker response from a disconnected session must
                            // never select the destination of a newer download.
                            val code = 41723 + nextSave
                            nextSave = (nextSave + 1) % 1024
                            save = Download(bytes, current, promise, code)
                            val name = "${prefix}_${System.currentTimeMillis()}.$extension"
                            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
                                .addCategory(Intent.CATEGORY_OPENABLE).setType(mime)
                                .putExtra(Intent.EXTRA_TITLE, name)
                            activity.startActivityForResult(intent, code)
                        } else {
                            dialog?.dismiss()
                            val view = if (player != null) controls(activity, player) else
                                ImageView(activity).apply {
                                    setImageBitmap(photo)
                                    adjustViewBounds = true
                                    scaleType = ImageView.ScaleType.FIT_CENTER
                                }
                            val currentDialog = AlertDialog.Builder(activity)
                                .setTitle(if (player != null) "VOICE NOTE" else "RECEIPT")
                                .setPositiveButton("CLOSE", null).setView(view).create()
                            dialog = currentDialog
                            currentDialog.setOnDismissListener {
                                player?.release()
                                if (dialog === currentDialog) dialog = null
                            }
                            currentDialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                            currentDialog.show()
                            promise.resolve(null)
                        }
                    } catch (_: Exception) {
                        if (save?.promise === promise) save = null
                        player?.release()
                        promise.reject("FLEET_OPEN", "Could not open this file.")
                    }
                }
            } catch (_: AccessChanged) {
                promise.reject("FLEET_DENIED", "Rank access changed.")
            } catch (_: Exception) {
                promise.reject("FLEET_READ", "Could not load this file.")
            }
        }
    }

    private fun fetch(token: String, payload: JSONObject): Pair<ByteArray, String> {
        val conn = URL(ENDPOINT).openConnection() as HttpsURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            conn.connectTimeout = 15000
            conn.readTimeout = 60000
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(payload.toString().toByteArray()) }
            val status = conn.responseCode
            if (status == 401 || status == 403) throw AccessChanged()
            require(status == 200)
            val result = ByteArrayOutputStream()
            val buffer = ByteArray(32768)
            conn.inputStream.use {
                while (true) {
                    val count = it.read(buffer)
                    if (count < 0) break
                    check(result.size() + count <= LIMIT)
                    result.write(buffer, 0, count)
                }
            }
            val bytes = result.toByteArray()
            check(bytes.isNotEmpty() && digest("SHA-256", bytes) == conn.getHeaderField("X-Fleet-Sha256"))
            return bytes to conn.contentType.substringBefore(";")
        } finally {
            conn.disconnect()
        }
    }

    private fun preparePlayer(bytes: ByteArray): MediaPlayer {
        val file = File.createTempFile("fleet-voice-", ".m4a", context.cacheDir)
        val player = MediaPlayer()
        try {
            file.writeBytes(bytes)
            file.inputStream().use { player.setDataSource(it.fd) }
            player.prepare()
            return player
        } catch (error: Exception) {
            player.release()
            throw error
        } finally {
            file.delete()
        }
    }

    private fun controls(activity: Activity, player: MediaPlayer): LinearLayout {
        val layout = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        val position = SeekBar(activity).apply { max = player.duration }
        val button = Button(activity).apply { text = "PLAY  ·  ${player.duration / 1000} S" }
        position.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(view: SeekBar, progress: Int, fromUser: Boolean) {
                if (fromUser) player.seekTo(progress)
            }
            override fun onStartTrackingTouch(view: SeekBar) {}
            override fun onStopTrackingTouch(view: SeekBar) {}
        })
        val showTime = object : Runnable {
            override fun run() {
                if (position.isAttachedToWindow && player.isPlaying) {
                    position.progress = player.currentPosition
                    position.postDelayed(this, 250)
                }
            }
        }
        button.setOnClickListener {
            if (player.isPlaying) {
                player.pause()
                button.text = "PLAY"
            } else {
                player.start()
                button.text = "PAUSE"
                position.removeCallbacks(showTime)
                position.post(showTime)
            }
        }
        player.setOnCompletionListener {
            activity.runOnUiThread {
                if (position.isAttachedToWindow) {
                    button.text = "REPLAY"
                    position.progress = 0
                }
            }
        }
        layout.addView(position)
        layout.addView(button)
        return layout
    }

    override fun onHostResume() { voice.foreground = true }
    override fun onHostPause() {
        voice.foreground = false
        voice.clear()
        dialog?.dismiss()
    }
    override fun onHostDestroy() { reset() }
    override fun invalidate() {
        reset()
        voice.shutdown()
        context.removeActivityEventListener(listener)
        context.removeLifecycleEventListener(this)
        worker.shutdown()
        images.shutdown()
        super.invalidate()
    }
}
