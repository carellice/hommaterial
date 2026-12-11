package app.hommaterial.music

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.DocumentsContract
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import app.hommaterial.MainActivity
import app.hommaterial.data.ServerSync
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** A song of the chosen folder; [folder] is where it sits under it ("" for the folder itself, "Rock/Queen"). */
data class Track(
    val uri: String,
    val title: String,
    val artist: String,
    val album: String,
    /** The album it belongs to: the same name by another artist, or in another folder, is another album. */
    val albumKey: String,
    val folder: String,
    val disc: Int,
    val number: Int,
    val duration: Long,
    val modified: Long,
)

/**
 * The music of the folder chosen in the settings, with its subfolders. What the files say of
 * themselves (title, artist, album) is read once and kept in a file: a new scan reads only the
 * files that changed since.
 */
object MusicLibrary {
    private const val PREFS = "music"
    private const val KEY_FOLDER = "folder"
    private const val KEY_SERVER = "server"
    private val AUDIO_EXTENSIONS = setOf("mp3", "flac", "m4a", "aac", "ogg", "oga", "opus", "wav", "wma", "mka")

    private val _folder = MutableStateFlow<String?>(null)

    /** The tree of the chosen folder, null until one is chosen. */
    val folder: StateFlow<String?> = _folder.asStateFlow()
    private val _tracks = MutableStateFlow<List<Track>?>(null)

    /** Null until read from the file; ordered by artist, album and track number. */
    val tracks: StateFlow<List<Track>?> = _tracks.asStateFlow()
    val scanning = MutableStateFlow(false)

    /** Whether the music comes from the folder of the account on the home server instead of the phone. */
    val server = MutableStateFlow(false)

    /** Whether the home server could not be reached last time: then only the downloaded songs are shown. */
    val offline = MutableStateFlow(false)

    /** Whether the folder of the audiobooks was there at the last scan; null when not known (an older server). */
    val audiobooksFolder = MutableStateFlow<Boolean?>(null)

    /** Whether there is music to show at all: a folder of the phone, or the home server. */
    fun enabled(): Boolean = server.value || _folder.value != null
    private val mutex = Mutex()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Reads the folder again in the background, whatever page is left meanwhile. */
    fun refresh(context: Context) {
        scope.launch { scan(context.applicationContext) }
    }

    /** Like [setFolder], in the background. */
    fun choose(context: Context, tree: Uri?) {
        scope.launch { setFolder(context.applicationContext, tree) }
    }

    fun init(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        _folder.value = prefs.getString(KEY_FOLDER, null)
        server.value = prefs.getBoolean(KEY_SERVER, false) && ServerSync.active
        MusicDownloads.init(context)
        Thread { load(context) }.start()
    }

    /** Takes the music from the home server, or again from the phone, and reads it. */
    fun useServer(context: Context, on: Boolean) {
        val app = context.applicationContext
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_SERVER, on).apply()
        server.value = on
        offline.value = false
        synchronized(this) { _tracks.value = null }
        scope.launch {
            load(app)
            scan(app)
        }
    }

    private fun cacheFile(context: Context) = File(context.filesDir, if (server.value) "music-server.json" else "music.json")

    /** The tracks known, read from the file when they are not yet. */
    @Synchronized
    fun load(context: Context): List<Track> {
        _tracks.value?.let { return it }
        val list = runCatching {
            val array = JSONArray(cacheFile(context).readText())
            (0 until array.length()).map { i ->
                val o = array.getJSONObject(i)
                Track(
                    o.getString("uri"), o.getString("title"), o.getString("artist"), o.getString("album"),
                    o.getString("albumKey"), o.getString("folder"), o.getInt("disc"), o.getInt("number"),
                    o.getLong("duration"), o.getLong("modified"),
                )
            }
        }.getOrDefault(emptyList())
        _tracks.value = list
        return list
    }

    private fun save(context: Context, list: List<Track>) {
        val array = JSONArray()
        for (t in list) {
            array.put(
                JSONObject()
                    .put("uri", t.uri).put("title", t.title).put("artist", t.artist).put("album", t.album)
                    .put("albumKey", t.albumKey).put("folder", t.folder).put("disc", t.disc).put("number", t.number)
                    .put("duration", t.duration).put("modified", t.modified),
            )
        }
        cacheFile(context).writeText(array.toString())
    }

    /** Chooses [tree] as the folder of the music, or none; the old one stops being readable by the app. */
    suspend fun setFolder(context: Context, tree: Uri?) {
        val resolver = context.contentResolver
        _folder.value?.let { old ->
            runCatching { resolver.releasePersistableUriPermission(Uri.parse(old), Intent.FLAG_GRANT_READ_URI_PERMISSION) }
        }
        if (tree != null) resolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_FOLDER, tree?.toString()).apply()
        _folder.value = tree?.toString()
        _tracks.value = emptyList()
        withContext(Dispatchers.IO) { save(context, emptyList()) }
        if (tree != null) scan(context)
    }

    /** Reads the folder again: new files are added, removed ones go, changed ones are read again. */
    suspend fun scan(context: Context) = mutex.withLock {
        if (server.value) return@withLock scanServer(context)
        val tree = _folder.value?.let(Uri::parse) ?: return@withLock
        scanning.value = true
        try {
            withContext(Dispatchers.IO) {
                val known = load(context).associateBy { it.uri }
                val files = mutableListOf<Triple<Uri, String, Long>>()
                val dirs = mutableListOf<String>()
                walk(context, tree, DocumentsContract.getTreeDocumentId(tree), "", files, dirs)
                audiobooksFolder.value = dirs.any(Audiobooks::isFolder)
                val list = files.map { (uri, folder, modified) ->
                    known[uri.toString()]?.takeIf { it.modified == modified && it.folder == folder }
                        ?: read(context, uri, folder, modified)
                }.sortedWith(
                    compareBy<Track>({ it.artist.lowercase() }, { it.album.lowercase() }, { it.disc }, { it.number }, { it.title.lowercase() }),
                )
                save(context, list)
                _tracks.value = list
            }
        } catch (e: Exception) {
            // A folder that is gone, or no longer allowed, leaves what was known as it was.
            Log.w("Music", "scan failed", e)
        } finally {
            scanning.value = false
        }
    }

    /** Asks the home server for the songs of the account; without it, what was known stays, marked offline. */
    private suspend fun scanServer(context: Context) {
        scanning.value = true
        try {
            val answer = ServerSync.call("GET", "/api/music")
            val array = answer.optJSONArray("tracks") ?: JSONArray()
            audiobooksFolder.value = if (answer.has("audiobooks")) answer.optBoolean("audiobooks") else null
            val list = (0 until array.length()).map { i ->
                val o = array.getJSONObject(i)
                Track(
                    ServerSync.musicUrl(o.getString("path")), o.optString("title"), o.optString("artist"), o.optString("album"),
                    o.optString("albumKey"), o.optString("folder"), o.optInt("disc"), o.optInt("number"),
                    o.optLong("duration"), o.optLong("modified"),
                )
            }.sortedWith(
                compareBy<Track>({ it.artist.lowercase() }, { it.album.lowercase() }, { it.disc }, { it.number }, { it.title.lowercase() }),
            )
            withContext(Dispatchers.IO) { save(context, list) }
            _tracks.value = list
            offline.value = false
        } catch (e: java.io.IOException) {
            offline.value = true
        } catch (e: Exception) {
            Log.w("Music", "server scan failed", e)
        } finally {
            scanning.value = false
        }
    }

    /** Adds the audio files under [id] to [out], and the names of the folders at the top to [top]. */
    private fun walk(
        context: Context, tree: Uri, id: String, path: String,
        out: MutableList<Triple<Uri, String, Long>>, top: MutableList<String>,
    ) {
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
        val columns = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        )
        val dirs = mutableListOf<Pair<String, String>>()
        context.contentResolver.query(children, columns, null, null, null)?.use { c ->
            while (c.moveToNext()) {
                val child = c.getString(0)
                val name = c.getString(1) ?: continue
                val mime = c.getString(2).orEmpty()
                if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                    if (!name.startsWith(".")) dirs += child to name
                } else if (mime.startsWith("audio/") || name.substringAfterLast('.', "").lowercase() in AUDIO_EXTENSIONS) {
                    out += Triple(DocumentsContract.buildDocumentUriUsingTree(tree, child), path, c.getLong(3))
                }
            }
        }
        if (path.isEmpty()) top += dirs.map { it.second }
        for ((child, name) in dirs) walk(context, tree, child, if (path.isEmpty()) name else "$path/$name", out, top)
    }

    private fun read(context: Context, uri: Uri, folder: String, modified: Long): Track {
        val file = Uri.decode(uri.lastPathSegment.orEmpty()).substringAfterLast('/').substringBeforeLast('.')
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(context, uri)
            fun tag(key: Int) = retriever.extractMetadata(key)?.trim()?.takeIf { it.isNotEmpty() }
            val artist = tag(MediaMetadataRetriever.METADATA_KEY_ARTIST) ?: tag(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST).orEmpty()
            val album = tag(MediaMetadataRetriever.METADATA_KEY_ALBUM) ?: folder.substringAfterLast('/')
            val owner = tag(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST) ?: folder
            return Track(
                uri = uri.toString(),
                title = tag(MediaMetadataRetriever.METADATA_KEY_TITLE) ?: file,
                artist = artist,
                album = album,
                albumKey = "$album\u0000$owner",
                folder = folder,
                disc = tag(MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER)?.substringBefore('/')?.trim()?.toIntOrNull() ?: 0,
                number = tag(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER)?.substringBefore('/')?.trim()?.toIntOrNull() ?: 0,
                duration = tag(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0,
                modified = modified,
            )
        } catch (e: Exception) {
            // A file that cannot be read still plays, or is skipped by the player: it goes by its name.
            return Track(uri.toString(), file, "", folder.substringAfterLast('/'), "\u0000$folder", folder, 0, 0, 0, modified)
        } finally {
            runCatching { retriever.release() }
        }
    }
}

/**
 * The audiobooks: the songs under a folder named Audiolibri or Audiobooks at the top of the music.
 * Each folder in it is a book, its files the chapters; a file lying there alone is a book by itself.
 * Where each book was left is kept, to go on from there.
 */
object Audiobooks {
    private val FOLDERS = setOf("audiolibri", "audiobooks")
    private const val PREFS = "audiobooks"

    /** The folder the audiobooks go in, when uploaded from the phone. */
    const val FOLDER = "Audiolibri"

    fun isFolder(name: String): Boolean = name.lowercase() in FOLDERS

    fun isBook(track: Track): Boolean = isFolder(track.folder.substringBefore('/'))

    /** The book [track] is a chapter of. */
    fun key(track: Track): String = track.folder.split('/').let { if (it.size >= 2) "${it[0]}/${it[1]}" else track.uri }

    fun title(track: Track): String = track.folder.split('/').getOrNull(1) ?: track.title

    /** The chapters of [book], in their order. */
    fun chapters(tracks: List<Track>, book: String): List<Track> =
        tracks.filter { isBook(it) && key(it) == book }
            .sortedWith(compareBy(NaturalOrder) { it: Track -> it.folder }.thenBy { it.disc }.thenBy { it.number }.thenBy(NaturalOrder) { it.title })

    /** Names compared the way people count, ignoring case: "Parte 2" before "Parte 10". */
    val NaturalOrder: Comparator<String> = Comparator { a, b ->
        val x = CHUNKS.findAll(a.lowercase()).map { it.value }.toList()
        val y = CHUNKS.findAll(b.lowercase()).map { it.value }.toList()
        for (i in 0 until minOf(x.size, y.size)) {
            val p = x[i].trimStart('0')
            val q = y[i].trimStart('0')
            val c = if (x[i][0].isDigit() && y[i][0].isDigit()) compareValues(p.length, q.length).takeIf { it != 0 } ?: p.compareTo(q)
            else x[i].compareTo(y[i])
            if (c != 0) return@Comparator c
        }
        compareValues(x.size, y.size)
    }
    private val CHUNKS = Regex("""\d+|\D+""")

    /** The chapter where [book] was left, by its address, and how far into it, in milliseconds. */
    fun saved(context: Context, book: String): Pair<String, Long>? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(book, null)?.let {
            it.substringBeforeLast('\t') to (it.substringAfterLast('\t').toLongOrNull() ?: 0)
        }

    fun save(context: Context, book: String, uri: String, ms: Long) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(book, "$uri\t$ms").apply()

    /** A book listened to the end starts again from the beginning. */
    fun forget(context: Context, book: String) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(book).apply()

    /** The chapters of [book] listened to their end, by their address. */
    fun listened(context: Context, book: String): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getStringSet(DONE + book, null).orEmpty()

    fun markListened(context: Context, book: String, uri: String) {
        // The set handed out by the preferences must not be changed: a copy goes back.
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        prefs.edit().putStringSet(DONE + book, listened(context, book) + uri).apply()
    }

    private const val DONE = "done	"
}

/** What plays now, for the bar of the music page. */
data class NowPlaying(
    /** The address of the track that plays, to mark it in the lists. */
    val uri: String? = null,
    val title: String = "",
    val artist: String = "",
    val album: String = "",
    /** The picture held in the file, when it has one. */
    val artwork: ByteArray? = null,
    val playing: Boolean = false,
    val shuffle: Boolean = false,
    /** One of [Player.REPEAT_MODE_OFF], [Player.REPEAT_MODE_ALL] and [Player.REPEAT_MODE_ONE]. */
    val repeat: Int = Player.REPEAT_MODE_OFF,
    /** Whether something is in the queue at all. */
    val queued: Boolean = false,
    /** The audiobook that plays, null for music. */
    val book: String? = null,
    /** What plays after this one, in the order it will play. */
    val upcoming: List<QueueEntry> = emptyList(),
)

/** A song waiting in the queue: [index] is its place among the items of the player. */
data class QueueEntry(val index: Int, val title: String, val artist: String)

/** The music plays in [PlaybackService]; the app talks to it through a controller of its own. */
object MusicPlayer {
    private val _now = MutableStateFlow(NowPlaying())
    val now: StateFlow<NowPlaying> = _now.asStateFlow()
    private var controller: MediaController? = null
    private var connecting: ListenableFuture<MediaController>? = null
    private val waiting = mutableListOf<(MediaController) -> Unit>()

    private fun update(player: Player) {
        keepPlace(player)
        val meta = player.mediaMetadata
        _now.value = NowPlaying(
            uri = player.currentMediaItem?.mediaId,
            title = meta.title?.toString().orEmpty(),
            artist = meta.artist?.toString().orEmpty(),
            album = meta.albumTitle?.toString().orEmpty(),
            artwork = meta.artworkData,
            playing = player.isPlaying,
            shuffle = player.shuffleModeEnabled,
            repeat = player.repeatMode,
            queued = player.mediaItemCount > 0,
            book = book,
            upcoming = upcoming(player),
        )
    }

    /** The songs after the one that plays, in the order they will play, shuffled or not. */
    private fun upcoming(player: Player): List<QueueEntry> {
        val timeline = player.currentTimeline
        if (timeline.isEmpty) return emptyList()
        val out = mutableListOf<QueueEntry>()
        var i = player.currentMediaItemIndex
        while (out.size < QUEUE_SHOWN) {
            i = timeline.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, player.shuffleModeEnabled)
            if (i == C.INDEX_UNSET) break
            val meta = player.getMediaItemAt(i).mediaMetadata
            out += QueueEntry(i, meta.title?.toString().orEmpty(), meta.artist?.toString().orEmpty())
        }
        return out
    }

    private const val QUEUE_SHOWN = 300

    /** Runs [action] once connected to the service, which starts if it is not running. */
    private fun withController(context: Context, action: (MediaController) -> Unit) {
        controller?.takeIf { it.isConnected }?.let { return action(it) }
        waiting += action
        if (connecting != null) return
        val app = context.applicationContext
        val token = SessionToken(app, ComponentName(app, PlaybackService::class.java))
        val future = MediaController.Builder(app, token)
            .setListener(object : MediaController.Listener {
                override fun onDisconnected(controller: MediaController) {
                    this@MusicPlayer.controller = null
                    _now.value = NowPlaying()
                }
            })
            .buildAsync()
        connecting = future
        future.addListener({
            connecting = null
            val c = runCatching { future.get() }.getOrNull() ?: return@addListener waiting.clear()
            controller = c
            c.addListener(object : Player.Listener {
                override fun onEvents(player: Player, events: Player.Events) = update(player)

                // A chapter that ran to its end on its own was listened to.
                override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                    if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) return
                    val book = book ?: return
                    val context = app ?: return
                    val before = c.currentMediaItemIndex - 1
                    if (before >= 0) Audiobooks.markListened(context, book, c.getMediaItemAt(before).mediaId)
                }
            })
            update(c)
            waiting.toList().also { waiting.clear() }.forEach { it(c) }
        }, ContextCompat.getMainExecutor(app))
    }

    /** Keeps the bar of the page up to date with music left playing by an earlier visit. */
    fun attach(context: Context) = withController(context) {}

    /** The audiobook that plays, whose place is kept; null for music. */
    private var book: String? = null
    private var app: Context? = null
    private val placeHandler = Handler(Looper.getMainLooper())
    private val placeTick = object : Runnable {
        override fun run() {
            controller?.let(::keepPlace)
            if (book != null) placeHandler.postDelayed(this, PLACE_EVERY)
        }
    }
    private const val PLACE_EVERY = 10_000L

    /** Writes down where the audiobook that plays is, or forgets it once listened to the end. */
    private fun keepPlace(player: Player) {
        val book = book ?: return
        val context = app ?: return
        val uri = player.currentMediaItem?.mediaId ?: return
        if (player.playbackState == Player.STATE_ENDED) {
            Audiobooks.markListened(context, book, uri)
            Audiobooks.forget(context, book)
        } else Audiobooks.save(context, book, uri, player.currentPosition)
    }

    private fun startBook(context: Context, key: String?) {
        controller?.let(::keepPlace)
        book = key
        app = context.applicationContext
        placeHandler.removeCallbacks(placeTick)
        if (key != null) placeHandler.postDelayed(placeTick, PLACE_EVERY)
    }

    /**
     * Plays the audiobook [key] of [chapters]: from the chapter at [start] when given, else from where
     * it was left.
     */
    fun playBook(context: Context, key: String, chapters: List<Track>, start: Int? = null) {
        if (chapters.isEmpty()) return
        val saved = if (start == null) Audiobooks.saved(context, key) else null
        val index = saved?.let { (uri, _) -> chapters.indexOfFirst { it.uri == uri } }?.takeIf { it >= 0 }
        val items = chapters.map(::item)
        withController(context) { c ->
            startBook(context, key)
            c.shuffleModeEnabled = false
            c.repeatMode = Player.REPEAT_MODE_OFF
            c.setMediaItems(items, index ?: start ?: 0, if (index != null) saved?.second ?: 0 else 0)
            c.prepare()
            c.play()
        }
    }

    /** Plays [tracks] from the one at [start]; mixed, from a random one, when [shuffle]. */
    fun play(context: Context, tracks: List<Track>, start: Int = 0, shuffle: Boolean = false) {
        if (tracks.isEmpty()) return
        val items = tracks.map(::item)
        withController(context) { c ->
            startBook(context, null)
            c.shuffleModeEnabled = shuffle
            c.setMediaItems(items, if (shuffle && start == 0) tracks.indices.random() else start, 0)
            c.prepare()
            c.play()
        }
    }

    private fun item(t: Track): MediaItem =
        MediaItem.Builder()
            .setMediaId(t.uri)
            .setUri(t.uri)
            .setMediaMetadata(
                MediaMetadata.Builder().setTitle(t.title).setArtist(t.artist.ifEmpty { null }).setAlbumTitle(t.album).build(),
            )
            .build()

    /**
     * Puts [track] in the queue: right after the one that plays when [next], at its end otherwise.
     * With nothing in the queue it plays at once.
     */
    fun enqueue(context: Context, track: Track, next: Boolean) = withController(context) { c ->
        if (c.mediaItemCount == 0) {
            startBook(context, null)
            c.setMediaItems(listOf(item(track)))
            c.prepare()
            c.play()
        } else if (next) {
            // In shuffle too it plays next: the service orders the songs with NextShuffleOrder.
            c.addMediaItem(c.currentMediaItemIndex + 1, item(track))
        } else {
            c.addMediaItem(item(track))
        }
    }

    /** Jumps to the song at [index] of the queue. */
    fun playAt(context: Context, index: Int) = withController(context) {
        it.seekToDefaultPosition(index)
        it.play()
    }

    fun remove(context: Context, index: Int) = withController(context) { it.removeMediaItem(index) }

    fun toggle(context: Context) = withController(context) { if (it.isPlaying) it.pause() else it.play() }

    fun pause(context: Context) = withController(context) { it.pause() }

    /** Stops and empties the queue: nothing is left to show. */
    fun stop(context: Context) = withController(context) {
        startBook(context, null)
        setSleep(context, null)
        it.stop()
        it.clearMediaItems()
    }

    fun resume(context: Context) = withController(context) { it.play() }

    fun next(context: Context) = withController(context) { it.seekToNextMediaItem() }

    fun previous(context: Context) = withController(context) { it.seekToPrevious() }

    /** The song before, even when this one is past its start: for a swipe on the cover. */
    fun previousTrack(context: Context) = withController(context) { it.seekToPreviousMediaItem() }

    fun setShuffle(context: Context, on: Boolean) = withController(context) { it.shuffleModeEnabled = on }

    /** Off, then the whole queue again and again, then the same track. */
    fun cycleRepeat(context: Context) = withController(context) {
        it.repeatMode = when (it.repeatMode) {
            Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
            Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
            else -> Player.REPEAT_MODE_OFF
        }
    }

    fun seekTo(context: Context, ms: Long) = withController(context) { it.seekTo(ms) }

    /** Moves [ms] forward in the track that plays, or back when negative. */
    fun skip(context: Context, ms: Long) = withController(context) { it.seekTo((it.currentPosition + ms).coerceAtLeast(0)) }

    private val sleepHandler = Handler(Looper.getMainLooper())
    private val _sleepAt = MutableStateFlow<Long?>(null)

    /** When the sleep timer pauses the music, as wall-clock milliseconds; null without one. */
    val sleepAt: StateFlow<Long?> = _sleepAt.asStateFlow()

    /** Pauses the music in [minutes]; null takes the timer away. The music keeps the app alive meanwhile. */
    fun setSleep(context: Context, minutes: Int?) {
        sleepHandler.removeCallbacksAndMessages(null)
        _sleepAt.value = null
        if (minutes == null) return
        val app = context.applicationContext
        val delay = minutes * 60_000L
        sleepHandler.postAtTime({
            _sleepAt.value = null
            pause(app)
        }, SystemClock.uptimeMillis() + delay)
        _sleepAt.value = System.currentTimeMillis() + delay
    }

    /** Where the track is and how long it lasts, in milliseconds: read often, while the player is in sight. */
    fun position(): Long = controller?.currentPosition ?: 0

    fun duration(): Long = controller?.duration?.takeIf { it > 0 } ?: 0
}

/** Plays in the background, with the controls of the notification, the lock screen and headphones. */
class PlaybackService : MediaSessionService() {
    private var session: MediaSession? = null

    override fun onCreate() {
        super.onCreate()
        // The songs of the home server want the session of the account, added to each request.
        val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true)
        val withSession = ResolvingDataSource.Factory(DefaultDataSource.Factory(this, http)) { spec ->
            val token = ServerSync.sessionToken()
            if (token != null && ServerSync.isServerUrl(spec.uri.toString())) spec.withAdditionalHeaders(mapOf("X-Session" to token)) else spec
        }
        val player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(withSession))
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
                true,
            )
            .setHandleAudioBecomingNoisy(true)
            .build()
            .apply { setShuffleOrder(NextShuffleOrder(IntArray(0))) }
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        session = MediaSession.Builder(this, player)
            .setSessionActivity(open)
            .setCallback(object : MediaSession.Callback {
                // The address of a file is not always handed over with the item: its id is the address.
                override fun onAddMediaItems(
                    mediaSession: MediaSession,
                    controller: MediaSession.ControllerInfo,
                    mediaItems: MutableList<MediaItem>,
                ): ListenableFuture<MutableList<MediaItem>> =
                    Futures.immediateFuture(
                        mediaItems.map { item ->
                            // A song of the server that is on the phone plays from there, also without a network.
                            val local = MusicDownloads.local(this@PlaybackService, item.mediaId)
                            item.buildUpon().setUri(local?.let { Uri.fromFile(it) } ?: Uri.parse(item.mediaId)).build()
                        }.toMutableList(),
                    )
            })
            .build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    // Swiping the app away stops the music only when it was not playing.
    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = session?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) stopSelf()
    }

    override fun onDestroy() {
        session?.run {
            player.release()
            release()
        }
        session = null
        super.onDestroy()
    }
}
