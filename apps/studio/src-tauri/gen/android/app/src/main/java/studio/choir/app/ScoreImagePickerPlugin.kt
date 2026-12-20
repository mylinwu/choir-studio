package studio.choir.app

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import androidx.annotation.Keep
import androidx.core.content.FileProvider
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

@Keep
@TauriPlugin
class ScoreImagePickerPlugin(private val activity: Activity) : Plugin(activity) {
    private val directory get() = File(activity.cacheDir, "score-image-picker").apply { mkdirs() }
    private var cameraFile: File? = null

    @Command
    fun pick(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                val intent = if (invoke.getArgs().optBoolean("camera")) {
                    val file = File.createTempFile("picked-", ".jpg", directory)
                    cameraFile = file
                    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
                    Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                        putExtra(MediaStore.EXTRA_OUTPUT, uri)
                        clipData = ClipData.newRawUri("score", uri)
                        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                } else if (Build.VERSION.SDK_INT >= 33) {
                    Intent(MediaStore.ACTION_PICK_IMAGES).apply { type = "image/*" }
                } else {
                    Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        type = "image/*"
                        addCategory(Intent.CATEGORY_OPENABLE)
                    }
                }
                startActivityForResult(invoke, intent, "imageResult")
            } catch (e: Exception) {
                cameraFile?.delete()
                cameraFile = null
                invoke.reject("无法打开相机或系统相册", e)
            }
        }
    }

    @ActivityCallback
    fun imageResult(invoke: Invoke, result: ActivityResult) {
        val captured = cameraFile
        cameraFile = null
        if (result.resultCode != Activity.RESULT_OK) {
            captured?.delete()
            invoke.resolve()
            return
        }
        if (captured != null) {
            invoke.resolve(JSObject().put("file", captured.name).put("name", "拍照谱面.jpg"))
            return
        }
        val uri = result.data?.data ?: run {
            invoke.reject("相册没有返回所选图片")
            return
        }
        // 在应用进程内使用系统授予的临时 URI 权限，避免 WebView 无法读取相册提供的文件。
        Thread {
            var file: File? = null
            try {
                val resolver = activity.contentResolver
                val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                    ?.use { cursor ->
                        val column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (column >= 0 && cursor.moveToFirst()) cursor.getString(column) else null
                    } ?: "相册谱面"
                val local = File.createTempFile("picked-", ".image", directory)
                file = local
                val selected = resolver.openInputStream(uri) ?: error("相册图片不可读")
                selected.use { src ->
                    local.outputStream().use { dst ->
                        val buffer = ByteArray(64 * 1024)
                        var total = 0L
                        while (true) {
                            val count = src.read(buffer)
                            if (count < 0) break
                            total += count
                            check(total <= 64L * 1024 * 1024) { "图片超过 64 MB" }
                            dst.write(buffer, 0, count)
                        }
                    }
                }
                invoke.resolve(JSObject().put("file", local.name).put("name", name))
            } catch (e: Exception) {
                file?.delete()
                invoke.reject("无法读取所选照片：${e.message ?: "未知错误"}", e)
            }
        }.start()
    }
}
