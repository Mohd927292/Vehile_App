package com.rna.vehicle_details_v2

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.concurrent.Executors

// A table has exactly one playback slot. Decoding and downloads happen off the
// UI thread. Only the latest selected recording can start or change playback.
internal class FleetVoice(private val app: ReactApplicationContext) {
    private val workers = Executors.newFixedThreadPool(2)
    private val manager = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val attrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    @Volatile var foreground = true
    @Volatile private var selected: String? = null
    private var player: MediaPlayer? = null
    private var finished = false
    private var listening = false
    private var hasFocus = false
    private val listener = AudioManager.OnAudioFocusChangeListener {
        if (it < 0) app.runOnUiQueueThread { pause() }
    }
    private val focus = if (Build.VERSION.SDK_INT >= 26) {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(attrs).setOnAudioFocusChangeListener(listener)
            .setWillPauseWhenDucked(true).build()
    } else null
    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) pause()
        }
    }

    @Suppress("DEPRECATION")
    private fun start(target: MediaPlayer) {
        check(foreground && target === player)
        if (!hasFocus) {
            val result = if (Build.VERSION.SDK_INT >= 26)
                manager.requestAudioFocus(requireNotNull(focus))
            else manager.requestAudioFocus(listener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            check(result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
            hasFocus = true
        }
        if (!listening) {
            ContextCompat.registerReceiver(app, unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED)
            listening = true
        }
        if (finished) target.seekTo(0)
        finished = false
        target.start()
    }

    @Suppress("DEPRECATION")
    private fun abandon() {
        if (listening) {
            runCatching { app.unregisterReceiver(unplugged) }
            listening = false
        }
        if (hasFocus) {
            if (Build.VERSION.SDK_INT >= 26) manager.abandonAudioFocusRequest(requireNotNull(focus))
            else manager.abandonAudioFocus(listener)
            hasFocus = false
        }
    }

    private fun pause() {
        runCatching { player?.let { if (it.isPlaying) it.pause() } }
        abandon()
    }

    private fun release() {
        selected = null
        player?.release()
        player = null
        finished = false
        abandon()
    }

    private fun snapshot(target: MediaPlayer) = Arguments.createMap().apply {
        putInt("duration", target.duration)
        putInt("position", if (finished) target.duration else target.currentPosition)
        putBoolean("playing", target.isPlaying)
        putBoolean("finished", finished)
    }

    fun play(id: String, promise: Promise, source: () -> MediaPlayer) {
        app.runOnUiQueueThread {
            release()
            if (!foreground || app.currentActivity == null || workers.isShutdown) {
                promise.reject("FLEET_CANCELLED", "Table closed.")
                return@runOnUiQueueThread
            }
            selected = id
            workers.execute {
                try {
                    if (selected != id) {
                        promise.reject("FLEET_CANCELLED", "Selection changed.")
                        return@execute
                    }
                    val prepared = source()
                    app.runOnUiQueueThread ready@{
                        if (!foreground || selected != id) {
                            prepared.release()
                            promise.reject("FLEET_CANCELLED", "Selection changed.")
                            return@ready
                        }
                        player = prepared
                        try {
                            check(prepared.duration > 0)
                            prepared.setOnCompletionListener { completed ->
                                if (player === completed) {
                                    finished = true
                                    abandon()
                                }
                            }
                            prepared.setOnErrorListener { failed, _, _ ->
                                if (player === failed) release()
                                true
                            }
                            start(prepared)
                            promise.resolve(snapshot(prepared))
                        } catch (_: Exception) {
                            release()
                            promise.reject("FLEET_OPEN", "Cannot start playback.")
                        }
                    }
                } catch (_: AccessChanged) {
                    promise.reject("FLEET_DENIED", "Rank access changed.")
                } catch (_: Exception) {
                    promise.reject("FLEET_READ", "Could not load voice note.")
                }
            }
        }
    }

    fun control(id: String, action: String, position: Double, promise: Promise) {
        app.runOnUiQueueThread {
            if (id != selected || action == "stop") {
                if (id == selected) release()
                promise.resolve(null)
                return@runOnUiQueueThread
            }
            try {
                val target = requireNotNull(player)
                when (action) {
                    "pause" -> pause()
                    "resume" -> start(target)
                    "seek" -> {
                        finished = false
                        target.seekTo(position.toInt().coerceIn(0, target.duration - 1))
                    }
                    "progress" -> Unit
                    else -> error("Unknown playback command")
                }
                promise.resolve(snapshot(target))
            } catch (_: Exception) {
                release()
                promise.reject("FLEET_OPEN", "Could not control playback.")
            }
        }
    }

    fun clear() { app.runOnUiQueueThread { release() } }
    fun shutdown() { workers.shutdown() }
}
