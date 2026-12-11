package app.hommaterial.music

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.widget.Toast
import app.hommaterial.R
import app.hommaterial.data.ServerSync
import app.hommaterial.str
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Sends songs of the phone to the folder of the account on the home server, as the web app does:
 * chosen one by one, or a whole folder with its subfolders.
 */
object MusicUploads {
    // The formats the server takes.
    private val AUDIO = setOf("mp3", "m4a", "aac", "flac", "ogg", "oga", "opus", "wav")

    private val _progress = MutableStateFlow<Pair<Int, Int>?>(null)

    /** The song being sent and how many in all, counted from 1; null when nothing is sent. */
    val progress: StateFlow<Pair<Int, Int>?> = _progress.asStateFlow()

    // shortcut: uploads run in the process of the app, not in a foreground service; fine while the app stays open, add one if long uploads get cut.
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mutex = Mutex()

    /** Sends the songs at [uris], each by its name, to the top of the folder of the account, or into its folder [under]. */
    fun uploadFiles(context: Context, uris: List<Uri>, under: String = "") {
        val app = context.applicationContext
        scope.launch { upload(app, uris.map { it to under + name(app, it) }) }
    }

    /** Sends the songs of the folder [tree], with its subfolders, into a folder of the same name, inside [under]. */
    fun uploadFolder(context: Context, tree: Uri, under: String = "") {
        val app = context.applicationContext
        scope.launch {
            val root = DocumentsContract.getTreeDocumentId(tree)
            val files = runCatching {
                val out = mutableListOf<Pair<Uri, String>>()
                walk(app, tree, root, under + name(app, DocumentsContract.buildDocumentUriUsingTree(tree, root)), out)
                out
            }.getOrDefault(emptyList())
            upload(app, files)
        }
    }

    private suspend fun upload(context: Context, all: List<Pair<Uri, String>>) {
        val songs = all.filter { (_, path) -> path.substringAfterLast('.', "").lowercase() in AUDIO }
        if (songs.isEmpty()) {
            tell(context, str(R.string.music_upload_none))
            return
        }
        var failed = 0
        mutex.withLock {
            songs.forEachIndexed { i, (uri, path) ->
                _progress.value = i + 1 to songs.size
                try {
                    send(context, uri, path)
                } catch (e: Exception) {
                    failed++
                }
            }
            _progress.value = null
        }
        tell(context, if (failed == 0) str(R.string.music_uploaded, songs.size) else str(R.string.music_upload_failed, failed, songs.size))
        MusicLibrary.refresh(context)
    }

    private fun send(context: Context, uri: Uri, path: String) {
        val url = ServerSync.musicUrl(path).ifEmpty { throw IOException("no server") }
        val size = context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else -1L
        } ?: -1L
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "PUT"
            doOutput = true
            connectTimeout = 10_000
            readTimeout = 120_000
            if (size >= 0) setFixedLengthStreamingMode(size) else setChunkedStreamingMode(64 * 1024)
            setRequestProperty("Content-Type", "application/octet-stream")
            ServerSync.sessionToken()?.let { setRequestProperty("X-Session", it) }
        }
        try {
            val input = context.contentResolver.openInputStream(uri) ?: throw IOException("unreadable")
            input.use { it.copyTo(connection.outputStream, 64 * 1024) }
            connection.outputStream.close()
            if (connection.responseCode !in 200..299) throw IOException("HTTP ${connection.responseCode}")
        } finally {
            connection.disconnect()
        }
    }

    /** The files under the document [id] of [tree], each with its path from the chosen folder, [path] included. */
    private fun walk(context: Context, tree: Uri, id: String, path: String, out: MutableList<Pair<Uri, String>>) {
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
        val columns = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
        )
        val dirs = mutableListOf<Pair<String, String>>()
        context.contentResolver.query(children, columns, null, null, null)?.use { c ->
            while (c.moveToNext()) {
                val child = c.getString(0)
                val name = c.getString(1) ?: continue
                if (c.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR) {
                    if (!name.startsWith(".")) dirs += child to name
                } else {
                    out += DocumentsContract.buildDocumentUriUsingTree(tree, child) to "$path/$name"
                }
            }
        }
        for ((child, name) in dirs) walk(context, tree, child, "$path/$name", out)
    }

    private fun name(context: Context, uri: Uri): String =
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        } ?: uri.lastPathSegment.orEmpty().substringAfterLast('/').substringAfterLast(':')

    private fun tell(context: Context, text: String) =
        Handler(Looper.getMainLooper()).post { Toast.makeText(context, text, Toast.LENGTH_SHORT).show() }
}
