package studio.choir.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.enableEdgeToEdge
import java.io.File

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // 重建 Activity 时 intent 还是旧的，不能再导入一次。
    if (savedInstanceState == null) stash(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    stash(intent)
  }

  // 前端通过 take_incoming 命令取走 cache/incoming 下的文件。
  private fun stash(intent: Intent?) {
    val uri = incomingUri(intent ?: return) ?: return
    try {
      val mime = intent.type ?: contentResolver.getType(uri)
      val dir = File(cacheDir, "incoming/" + System.currentTimeMillis()).apply { mkdirs() }
      val name = fileName(uri, mime)
      val part = File(dir, "$name.part")
      val input = contentResolver.openInputStream(uri) ?: return
      var size = 0L
      input.use { src ->
        part.outputStream().use { dst ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val n = src.read(buffer)
            if (n < 0) break
            size += n
            if (size > MAX_SIZE) {
              part.delete()
              dir.delete()
              return
            }
            dst.write(buffer, 0, n)
          }
        }
      }
      part.renameTo(File(dir, name))
    } catch (_: Exception) {
      // 无权限或流已失效时放弃，用户仍可在应用内手动导入。
    }
  }

  @Suppress("DEPRECATION")
  private fun incomingUri(intent: Intent): Uri? =
    when (intent.action) {
      Intent.ACTION_VIEW -> intent.data
      Intent.ACTION_SEND ->
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else intent.getParcelableExtra(Intent.EXTRA_STREAM)
      else -> null
    }

  private fun fileName(uri: Uri, mime: String?): String {
    var name: String? = null
    if (uri.scheme == "content") {
      contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) name = it.getString(0)
      }
    }
    var result = (name ?: uri.lastPathSegment ?: "score").substringAfterLast('/')
      .replace(Regex("[\\\\/:*?\"<>|]"), "_")
      .ifBlank { "score" }
    // 部分应用给出的名字没有扩展名，按类型补上，否则应用不知道怎么解析。
    if (!Regex("\\.[A-Za-z0-9]{2,8}$").containsMatchIn(result)) {
      result += if (mime?.contains("pdf") == true) ".pdf" else ".xml"
    }
    return result
  }

  private companion object {
    const val MAX_SIZE = 64L * 1024 * 1024
  }
}
