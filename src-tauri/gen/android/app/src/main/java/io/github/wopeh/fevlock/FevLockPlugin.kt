package io.github.wopeh.fevlock

import android.app.Activity
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
import android.os.Process
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.ActivityResult
import java.io.FileNotFoundException
import java.security.MessageDigest
import java.util.UUID
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class ClipboardTextArgs {
  lateinit var text: String
}

@InvokeArg
class CreateDocumentArgs {
  lateinit var name: String
  /** FevLock goes on with the new file, so it keeps a lasting read/write permission. */
  var keep: Boolean = false
  /** Where the picker should start ("Save it again…", US-18): the old file's address. */
  var initialUri: String? = null
}

@InvokeArg
class UriArgs {
  lateinit var uri: String
}

@InvokeArg
class WriteDocumentArgs {
  lateinit var uri: String
  /** The encrypted vault, base64. */
  lateinit var data: String
}

@InvokeArg
class BackLayersArgs {
  var open: Boolean = false
}

/**
 * FevLock's own Android code, called from Rust (src-tauri/src/android.rs). Never from
 * the webview: no plugin permissions are granted to it (TD-03).
 */
@TauriPlugin
class FevLockPlugin(private val activity: Activity) : Plugin(activity) {
  companion object {
    /** The clip label FevLock uses, to recognise its own copy later. */
    private const val CLIP_LABEL = "FevLock"
    /** ClipDescription.EXTRA_IS_SENSITIVE before Android 13 knew the constant. */
    private const val EXTRA_IS_SENSITIVE = "android.content.extra.IS_SENSITIVE"
    /** FevLock's marker on its own clip (a random id per copy, no secret). */
    private const val EXTRA_COPY_ID = "io.github.wopeh.fevlock.COPY_ID"
    /** How soon after FevLock's copy a clip still counts as an echo of it. */
    private const val ECHO_WINDOW_MS = 2_000L
  }

  private val clipboard: ClipboardManager
    get() = activity.getSystemService(ClipboardManager::class.java)

  // ----- Clipboard (US-09) ------------------------------------------------------------

  /** Marks the latest copy, so clearing can tell it apart without reading the text. */
  private var copyId: String? = null
  /** When it was made (System.currentTimeMillis, like ClipDescription.getTimestamp). */
  private var copiedAt: Long? = null

  /** Copies a secret, flagged as sensitive so Android 13+ hides it in its preview. */
  /** Whether the page has a layer open that back closes (MainActivity, US-16 AC 3). */
  @Command
  fun setBackLayers(invoke: Invoke) {
    val args = invoke.parseArgs(BackLayersArgs::class.java)
    activity.runOnUiThread {
      (activity as? MainActivity)?.setLayerOpen(args.open)
      invoke.resolve()
    }
  }

  @Command
  fun writeSecret(invoke: Invoke) {
    val args = invoke.parseArgs(ClipboardTextArgs::class.java)
    val id = UUID.randomUUID().toString()
    val clip = ClipData.newPlainText(CLIP_LABEL, args.text)
    clip.description.extras = PersistableBundle().apply {
      val key = if (Build.VERSION.SDK_INT >= 33) ClipDescription.EXTRA_IS_SENSITIVE else EXTRA_IS_SENSITIVE
      putBoolean(key, true)
      putString(EXTRA_COPY_ID, id)
    }
    copiedAt = System.currentTimeMillis()
    clipboard.setPrimaryClip(clip)
    copyId = id
    invoke.resolve()
  }

  /**
   * Clears FevLock's copy and leaves anything copied since alone. It checks the clip's
   * description (see [isOurCopy]), never the text: reading the text makes Android show
   * "FevLock pasted from your clipboard". When Android hides the clipboard (FevLock in
   * the background, Android 10+), it clears without checking (US-09), by writing an
   * empty clip: background apps may write the clipboard but not clear or read it.
   */
  @Command
  fun clearIfOurs(invoke: Invoke) {
    val inFocus = activity.hasWindowFocus()
    val description = if (inFocus) clipboard.primaryClipDescription else null
    val ours = !inFocus || (description != null && isOurCopy(description))
    if (ours) wipe(inFocus)
    copyId = null
    copiedAt = null
    invoke.resolve(JSObject().put("cleared", ours))
  }

  /**
   * FevLock's clip, or a copy of it that the system put back moments later: the
   * emulator mirrors the clipboard to the computer and writes it back as "host
   * clipboard", and phone clipboard managers may do the same. Anything copied later
   * than [ECHO_WINDOW_MS] after FevLock's copy is someone else's.
   */
  private fun isOurCopy(description: ClipDescription): Boolean {
    if (copyId != null && description.extras?.getString(EXTRA_COPY_ID) == copyId) return true
    val at = copiedAt ?: return false
    return description.timestamp in at..(at + ECHO_WINDOW_MS)
  }

  /** Lock or exit: clear whatever is there. */
  @Command
  fun clear(invoke: Invoke) {
    wipe(activity.hasWindowFocus())
    copyId = null
    copiedAt = null
    invoke.resolve()
  }

  private fun wipe(inFocus: Boolean) {
    if (!inFocus) {
      // Replaces the secret even where clearing is refused. Sensitive, so no preview.
      val empty = ClipData.newPlainText("", "")
      empty.description.extras = PersistableBundle().apply {
        val key = if (Build.VERSION.SDK_INT >= 33) ClipDescription.EXTRA_IS_SENSITIVE else EXTRA_IS_SENSITIVE
        putBoolean(key, true)
      }
      clipboard.setPrimaryClip(empty)
    }
    clipboard.clearPrimaryClip()
  }

  // ----- Files (US-16 AC 11, 12; TD-02 B) ---------------------------------------------

  /**
   * The system "create file" picker. Resolves `{ uri }`, or `{ uri: null }` if cancelled.
   * With `keep`, the file becomes the vault FevLock works on (US-17 "Save a copy as…"), so
   * it keeps a lasting permission as for "Open existing vault"; a backup copy (US-16 AC 12)
   * does not.
   */
  @Command
  fun createDocument(invoke: Invoke) {
    val args = invoke.parseArgs(CreateDocumentArgs::class.java)
    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      // No MIME type is registered for .fevlock; this keeps the name as typed.
      type = "application/octet-stream"
      putExtra(Intent.EXTRA_TITLE, args.name)
      // A hint: the picker opens in its usual folder when it can't find this one.
      args.initialUri?.let { putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(it)) }
    }
    startActivityForResult(invoke, intent, "pickedDocument")
  }

  @ActivityCallback
  fun pickedDocument(invoke: Invoke, result: ActivityResult) {
    val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
    if (uri != null && invoke.parseArgs(CreateDocumentArgs::class.java).keep && !keepAccess(invoke, uri)) return
    invoke.resolve(JSObject().put("uri", uri?.toString()).put("name", uri?.let { displayName(it) }))
  }

  /** Takes the lasting read/write permission for a picked file; rejects `invoke` if Android refuses it. */
  private fun keepAccess(invoke: Invoke, uri: Uri): Boolean =
    try {
      activity.contentResolver.takePersistableUriPermission(
        uri,
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      )
      true
    } catch (e: SecurityException) {
      invoke.reject("FevLock can't keep access to this file, so it couldn't save your changes there. Pick a file in another place.")
      false
    }

  /**
   * "Open existing vault" (US-16 AC 11): the system "open file" picker. FevLock keeps a
   * lasting read/write permission, so the vault is remembered after a restart.
   */
  @Command
  fun openDocument(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      // No MIME type is registered for .fevlock; the header check rejects other files.
      type = "*/*"
      addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
          Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
      )
    }
    startActivityForResult(invoke, intent, "openedDocument")
  }

  @ActivityCallback
  fun openedDocument(invoke: Invoke, result: ActivityResult) {
    val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
    if (uri == null) {
      invoke.resolve(JSObject().put("uri", null))
      return
    }
    if (!keepAccess(invoke, uri)) return
    invoke.resolve(JSObject().put("uri", uri.toString()).put("name", displayName(uri)))
  }

  /** The whole file, base64. Rejects "NotFound" or "PermissionLost" where it can tell. */
  @Command
  fun readDocument(invoke: Invoke) {
    val args = invoke.parseArgs(UriArgs::class.java)
    inBackground(invoke) {
      val uri = Uri.parse(args.uri)
      val bytes = unlessGone(uri) { activity.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
        ?: throw FileNotFoundException("the file could not be opened")
      invoke.resolve(JSObject().put("data", Base64.encodeToString(bytes, Base64.NO_WRAP)))
    }
  }

  /**
   * The file's name, if it is still there and FevLock still holds its lasting permission
   * (lost when the file was deleted, or the provider was removed). The file is opened as
   * well: Android 9 gives the name of a picked path whether a file is there or not (SP7).
   */
  @Command
  fun documentName(invoke: Invoke) {
    val args = invoke.parseArgs(UriArgs::class.java)
    inBackground(invoke) {
      val uri = Uri.parse(args.uri)
      if (!holds(uri)) throw SecurityException("FevLock no longer has access to this file")
      val name = displayName(uri) ?: throw FileNotFoundException("the file is gone")
      activity.contentResolver.openFileDescriptor(uri, "r")?.close()
        ?: throw FileNotFoundException("the file is gone")
      invoke.resolve(JSObject().put("name", name))
    }
  }

  /** FevLock stopped using the file: give the lasting permission back. */
  @Command
  fun releaseDocument(invoke: Invoke) {
    val args = invoke.parseArgs(UriArgs::class.java)
    try {
      activity.contentResolver.releasePersistableUriPermission(
        Uri.parse(args.uri),
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      )
    } catch (_: SecurityException) {
      // Already gone.
    }
    invoke.resolve()
  }

  /**
   * Whether writing to the address of a file that is gone can bring it back: FevLock still
   * holds its lasting write permission, and the provider still answers for the address, as
   * Android 9 does for a picked path (SP7). Android 10 and later end the permission when the
   * file is deleted in the Files app; when another app deletes it, the permission stays but
   * the provider no longer knows the address. Then FevLock offers "Save it again…"
   * (US-18 AC 11).
   */
  @Command
  fun canRewriteDocument(invoke: Invoke) {
    val args = invoke.parseArgs(UriArgs::class.java)
    inBackground(invoke) {
      val uri = Uri.parse(args.uri)
      val answers = try {
        displayName(uri) != null
      } catch (e: Exception) {
        false
      }
      invoke.resolve(JSObject().put("writable", holds(uri) && answers))
    }
  }

  /** FevLock holds its lasting write permission for the file. */
  private fun holds(uri: Uri): Boolean =
    activity.contentResolver.persistedUriPermissions.any { it.uri == uri && it.isWritePermission }

  /**
   * File work on a picked file. Android 10 and later take every permission for a file away
   * when it is deleted in the Files app (its media-store address ends with it, SP7), so a
   * refusal while FevLock holds no permission for the file at all means the file is gone
   * (US-17 AC 5), not a write error.
   */
  private fun <T> unlessGone(uri: Uri, work: () -> T): T =
    try {
      work()
    } catch (e: SecurityException) {
      val granted = activity.checkUriPermission(
        uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      ) == PackageManager.PERMISSION_GRANTED
      if (holds(uri) || granted) throw e
      throw FileNotFoundException("the file is gone")
    }

  private fun displayName(uri: Uri): String? =
    activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) cursor.getString(0) else null
    }

  /** File work off the main thread, with errors as "NotFound" / "PermissionLost" codes. */
  private fun inBackground(invoke: Invoke, work: () -> Unit) {
    Thread {
      try {
        work()
      } catch (e: FileNotFoundException) {
        invoke.reject(e.message ?: "the file is gone", "NotFound")
      } catch (e: SecurityException) {
        invoke.reject(e.message ?: "FevLock no longer has access to this file", "PermissionLost")
      } catch (e: Exception) {
        invoke.reject(e.message ?: e.javaClass.simpleName)
      }
    }.start()
  }

  /**
   * Writes the whole file (TD-02 B): "wt" (write + truncate), then reads it back and
   * compares, because some providers ignore truncate and leave old bytes at the end.
   * Runs off the main thread.
   */
  @Command
  fun writeDocument(invoke: Invoke) {
    val args = invoke.parseArgs(WriteDocumentArgs::class.java)
    inBackground(invoke) {
      val uri = Uri.parse(args.uri)
      val bytes = Base64.decode(args.data, Base64.NO_WRAP)
      val resolver = activity.contentResolver
      val out = unlessGone(uri) { resolver.openOutputStream(uri, "wt") }
        ?: throw IllegalStateException("the file could not be opened")
      out.use { it.write(bytes); it.flush() }
      val back = unlessGone(uri) { resolver.openInputStream(uri)?.use { it.readBytes() } }
        ?: throw IllegalStateException("the file could not be read back")
      if (!MessageDigest.isEqual(sha256(back), sha256(bytes))) {
        throw IllegalStateException("the file did not read back the same (${back.size} of ${bytes.size} bytes)")
      }
      invoke.resolve()
    }
  }

  private fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)
}
