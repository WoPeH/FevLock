package io.github.wopeh.fevlock

import android.app.Activity
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.os.Build
import android.os.PersistableBundle
import java.util.UUID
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
}
