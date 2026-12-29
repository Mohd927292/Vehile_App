package com.rna.vehicle_details_v2

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.*
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors

private const val ROOT = "https://rna-triptrack-vehicle.web.app/releases/android"
private const val APK = "application/vnd.android.package-archive"
private const val MAX_BYTES = 150 * 1024 * 1024

// DownloadManager owns retries and restarts. Only a verified private copy can be shared with Android.
class TripUpdates(private val app: ReactApplicationContext) : ReactContextBaseJavaModule(app) {
    override fun getName() = "TripUpdates"
    override fun getConstants() = mutableMapOf<String, Any>(
        "code" to BuildConfig.VERSION_CODE, "version" to BuildConfig.VERSION_NAME,
        "enabled" to (BuildConfig.BUILD_TYPE == "release")
    )
    private val worker = Executors.newSingleThreadExecutor()
    private val manager by lazy { app.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager }
    private val prefs by lazy { app.getSharedPreferences("trip_update", Context.MODE_PRIVATE) }
    private val id get() = prefs.getLong("id", -1)
    private val storedBuild get() = prefs.getInt("build", 0)
    private val privateFile get() = File(app.cacheDir, "updates/vehicle_trip.apk")
    private fun download(build: Int) = File(
        requireNotNull(app.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)), "updates/$build.apk"
    )

    private fun clearDownload() {
        if (id >= 0) manager.remove(id)
        if (storedBuild > 0) download(storedBuild).delete()
        privateFile.delete()
        prefs.edit().clear().commit()
    }

    private fun enqueue(build: Int, hash: String, bytes: Int, metered: Boolean) {
        val file = download(build)
        file.parentFile?.mkdirs()
        file.delete()
        val request = DownloadManager.Request(Uri.parse("$ROOT/$build/vehicle_trip.apk"))
            .setDestinationUri(Uri.fromFile(file))
            .setTitle("TripTrack update")
            .setMimeType(APK)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setAllowedOverRoaming(false)
            .setAllowedOverMetered(metered)
        val task = manager.enqueue(request)
        if (!prefs.edit().putInt("build", build).putLong("id", task).putString("hash", hash)
                .putInt("bytes", bytes).putBoolean("metered", metered).commit()) {
            manager.remove(task)
            error("Unable to track download")
        }
    }

    @Suppress("DEPRECATION")
    private fun verify(build: Int, hash: String, bytes: Int): File {
        val source = download(build)
        val file = privateFile
        try {
            check(source.length() == bytes.toLong())
            file.parentFile?.mkdirs()
            val sha = MessageDigest.getInstance("SHA-256")
            source.inputStream().use { input ->
                file.outputStream().use { output ->
                    val buf = ByteArray(65536)
                    var remaining = bytes
                    while (remaining > 0) {
                        val n = input.read(buf, 0, minOf(buf.size, remaining))
                        check(n > 0)
                        output.write(buf, 0, n)
                        sha.update(buf, 0, n)
                        remaining -= n
                    }
                    check(input.read() == -1)
                }
            }
            check(sha.digest().joinToString("") { "%02x".format(it) } == hash)
            val pm = app.packageManager
            val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
            val current = pm.getPackageInfo(app.packageName, flags)
            val next = requireNotNull(pm.getPackageArchiveInfo(file.path, flags))
            fun signers(info: PackageInfo) = if (Build.VERSION.SDK_INT >= 28)
                info.signingInfo?.apkContentsSigners?.toSet() else info.signatures?.toSet()
            val installed = signers(current)
            check(!installed.isNullOrEmpty() && installed == signers(next))
            check(next.packageName == app.packageName && build > BuildConfig.VERSION_CODE)
            check(if (Build.VERSION.SDK_INT >= 28) next.longVersionCode == build.toLong() else next.versionCode == build)
            return file
        } catch (e: Exception) {
            clearDownload()
            throw e
        }
    }

    private fun openInstaller(file: File, promise: Promise) {
        app.runOnUiQueueThread {
            try {
                val activity = requireNotNull(app.currentActivity)
                val grant = Build.VERSION.SDK_INT >= 26 && !app.packageManager.canRequestPackageInstalls()
                val intent = if (grant) Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${app.packageName}"))
                    else Intent(Intent.ACTION_VIEW).setDataAndType(
                        FileProvider.getUriForFile(app, "${app.packageName}.updates", file), APK
                    ).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                activity.startActivity(intent)
                promise.resolve(if (grant) "permission" else "ready")
            } catch (e: Exception) {
                promise.reject("INSTALL", "Unable to open installer", e)
            }
        }
    }

    @ReactMethod
    fun update(action: String, build: Int, hash: String, bytes: Int, promise: Promise) {
        worker.execute {
            try {
                require(BuildConfig.BUILD_TYPE == "release")
                if (storedBuild in 1..BuildConfig.VERSION_CODE) clearDownload()
                if (action == "cleanup") {
                    promise.resolve("current")
                    return@execute
                }
                require(build > BuildConfig.VERSION_CODE && bytes in 1..MAX_BYTES && hash.matches(Regex("[a-f0-9]{64}")))
                require(build >= storedBuild)
                if (action == "later") {
                    clearDownload()
                    prefs.edit().putInt("skip", build).commit()
                    promise.resolve("later")
                    return@execute
                }
                if (action == "auto" && prefs.getInt("skip", -1) == build) {
                    promise.resolve("later")
                    return@execute
                }
                if (storedBuild != build || prefs.getString("hash", "") != hash || prefs.getInt("bytes", 0) != bytes ||
                    action == "retry" || (action == "mobile" && !prefs.getBoolean("metered", false))) {
                    require(action in listOf("auto", "mobile", "retry"))
                    clearDownload()
                    enqueue(build, hash, bytes, action == "mobile")
                }
                val status = manager.query(DownloadManager.Query().setFilterById(id))?.use { c ->
                    if (!c.moveToFirst()) return@use "failed"
                    fun column(key: String) = c.getLong(c.getColumnIndexOrThrow(key))
                    val done = column(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
                    when (column(DownloadManager.COLUMN_STATUS).toInt()) {
                        DownloadManager.STATUS_SUCCESSFUL -> "ready"
                        DownloadManager.STATUS_FAILED -> "failed"
                        DownloadManager.STATUS_PAUSED -> if (prefs.getBoolean("metered", false)) "paused" else "wifi"
                        else -> if (done <= 0 && !prefs.getBoolean("metered", false)) "wifi"
                            else "progress:${(100L * done / bytes).coerceIn(0, 100)}"
                    }
                } ?: "failed"
                if (action == "install" && status == "ready") {
                    openInstaller(verify(build, hash, bytes), promise)
                } else {
                    promise.resolve(status)
                }
            } catch (e: Exception) {
                promise.reject("UPDATE", "Cannot prepare this update", e)
            }
        }
    }

    override fun invalidate() {
        worker.shutdown()
        super.invalidate()
    }
}
