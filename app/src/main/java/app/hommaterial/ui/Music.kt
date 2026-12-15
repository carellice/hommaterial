package app.hommaterial.ui

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.util.LruCache
import android.widget.Toast
import androidx.compose.material.icons.automirrored.outlined.VolumeUp
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.automirrored.outlined.PlaylistPlay
import androidx.compose.material.icons.automirrored.outlined.QueueMusic
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.DownloadDone
import androidx.compose.material.icons.outlined.Forward5
import androidx.compose.material.icons.outlined.Replay5
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.runtime.produceState
import androidx.compose.ui.graphics.Shape
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.DocumentsContract
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Album
import androidx.compose.material.icons.outlined.Bedtime
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.MusicNote
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material.icons.outlined.RepeatOne
import androidx.compose.material.icons.outlined.Shuffle
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material.icons.outlined.SkipNext
import androidx.compose.material.icons.outlined.SkipPrevious
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import app.hommaterial.R
import app.hommaterial.quick.clock
import app.hommaterial.data.SettingsSearch
import app.hommaterial.music.Audiobooks
import app.hommaterial.music.MusicLibrary
import app.hommaterial.music.MusicDownloads
import app.hommaterial.music.MusicUploads
import app.hommaterial.data.ServerSync
import app.hommaterial.music.MusicPlayer
import app.hommaterial.music.NowPlaying
import app.hommaterial.music.Track
import app.hommaterial.plural
import app.hommaterial.str
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

/** The page of the music of the phone, once a folder is chosen in the settings. */
const val TAB_MUSIC = "music"

/** Whether the player covers the whole screen; the home draws it over everything. */
internal val musicExpanded = MutableStateFlow(false)

// The folder is read again the first time the page opens after the app starts; later with the button.
private var scannedThisRun = false

private const val ALBUM = "album:"
private const val ARTIST = "artist:"
private const val BOOK = "book:"

private fun artistName(track: Track) = track.artist.ifEmpty { str(R.string.music_unknown_artist) }

/** How deep a place of the page is: an opened album, or a subfolder, is further in than its list. */
private fun depth(opened: String?, path: String) = (if (opened != null) 1 else 0) + if (path.isEmpty()) 0 else path.count { it == '/' } + 1

@Composable
fun MusicPage() {
    val context = LocalContext.current
    val tracks by MusicLibrary.tracks.collectAsState()
    val scanning by MusicLibrary.scanning.collectAsState()
    val now by MusicPlayer.now.collectAsState()
    LaunchedEffect(Unit) {
        MusicPlayer.attach(context)
        if (!scannedThisRun) {
            scannedThisRun = true
            MusicLibrary.refresh(context)
        }
    }
    var view by rememberSaveable { mutableIntStateOf(0) }
    // An album or artist opened from its list, by its key.
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    // The folder shown on the page of the folders, "" for the chosen one.
    var path by rememberSaveable { mutableStateOf("") }
    var query by rememberSaveable { mutableStateOf("") }
    val focus = LocalFocusManager.current
    val searching = query.isNotBlank()
    BackHandler(enabled = searching) { query = "" }
    BackHandler(enabled = !searching && opened != null) { opened = null }
    BackHandler(enabled = !searching && opened == null && view == 4 && path.isNotEmpty()) { path = path.substringBeforeLast('/', "") }

    val server by MusicLibrary.server.collectAsState()
    val offline by MusicLibrary.offline.collectAsState()
    val downloaded by MusicDownloads.downloaded.collectAsState()
    val everything = tracks.orEmpty().let { list -> if (server && offline) list.filter { it.uri in downloaded } else list }
    // The audiobooks have a tab of their own, away from the music.
    val all = everything.filterNot(Audiobooks::isBook)
    val books = everything.filter(Audiobooks::isBook)
    val play = { list: List<Track>, start: Int, shuffle: Boolean -> MusicPlayer.play(context, list, start, shuffle) }
    val bottom = PaddingValues(bottom = BOTTOM_BAR_SPACE)

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
                SettingsSearchField(query, str(R.string.music_search_hint)) { query = it }
            }
            if (server && offline) {
                Row(Modifier.padding(horizontal = 24.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.CloudOff, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(str(R.string.music_offline), style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 12.dp))
                }
            }
            if (everything.isEmpty()) {
                Column(
                    Modifier.fillMaxSize().padding(32.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (scanning || tracks == null) CircularProgressIndicator()
                    Text(
                        str(if (scanning || tracks == null) R.string.music_reading else if (server) R.string.music_server_empty else R.string.music_empty),
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 16.dp),
                    )
                }
                return@Column
            }
            AnimatedContent(searching, transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(150)) }, label = "search") { shownSearch ->
                if (shownSearch) {
                    SearchResults(
                        all, query, now, bottom, play,
                        onArtist = { opened = ARTIST + it; view = 3; query = ""; focus.clearFocus() },
                        onAlbum = { opened = ALBUM + it; view = 2; query = ""; focus.clearFocus() },
                        onFolder = { path = it; opened = null; view = 4; query = ""; focus.clearFocus() },
                    )
                    return@AnimatedContent
                }
                Column {
                    val views = listOf(R.string.music_songs, R.string.music_recent, R.string.music_albums, R.string.music_artists, R.string.music_folders, R.string.music_books)
                    AppTabRow(views.map { str(it) }, view, onSelect = { view = it; opened = null })
                    AnimatedContent(
                        Triple(view, opened, path),
                        transitionSpec = {
                            // Another tab comes from its side; going in comes from the right, coming back from the left.
                            val forward = if (targetState.first != initialState.first) {
                                targetState.first > initialState.first
                            } else {
                                depth(targetState.second, targetState.third) >= depth(initialState.second, initialState.third)
                            }
                            val sign = if (forward) 1 else -1
                            val motion = spring<IntOffset>(stiffness = Spring.StiffnessMediumLow)
                            (slideInHorizontally(motion) { sign * it / 4 } + fadeIn())
                                .togetherWith(slideOutHorizontally(motion) { -sign * it / 4 } + fadeOut())
                        },
                        label = "music view",
                    ) { (shownView, shownOpened, shownPath) ->
                        if (shownOpened?.startsWith(BOOK) == true) {
                            val key = shownOpened.removePrefix(BOOK)
                            val chapters = Audiobooks.chapters(books, key)
                            Tracks(chapters, now, bottom, header = { BookHeader(key, chapters, onBack = { opened = null }) }, lines = 2, book = key, play = { _, start, _ ->
                                MusicPlayer.playBook(context, key, chapters, start)
                            })
                            return@AnimatedContent
                        }
                        if (shownOpened != null) {
                            val list = if (shownOpened.startsWith(ALBUM)) {
                                all.filter { it.albumKey == shownOpened.removePrefix(ALBUM) }
                                    .sortedWith(compareBy({ it.disc }, { it.number }, { it.title.lowercase() }))
                            } else {
                                all.filter { artistName(it) == shownOpened.removePrefix(ARTIST) }
                            }
                            val title = if (shownOpened.startsWith(ALBUM)) list.firstOrNull()?.album.orEmpty() else shownOpened.removePrefix(ARTIST)
                            Tracks(list, now, bottom, header = { Header(title, list, onBack = { opened = null }, play) }, play)
                            return@AnimatedContent
                        }
                        when (shownView) {
                            0 -> {
                                val sorted = all.sortedBy { it.title.lowercase() }
                                Tracks(sorted, now, bottom, header = { PlayButtons(sorted, play) }, play)
                            }
                            1 -> {
                                val recent = all.sortedByDescending { it.modified }.take(RECENT_SHOWN)
                                Tracks(recent, now, bottom, header = { PlayButtons(recent, play) }, play)
                            }
                            2 -> Groups(
                                all.groupBy { it.albumKey }.entries.sortedBy { it.value.first().album.lowercase() },
                                Icons.Outlined.Album,
                                bottom,
                                cover = corners(10.dp),
                                name = { it.first().album },
                                detail = { "${artistName(it.first())} · ${plural(R.plurals.music_tracks, it.size)}" },
                            ) { opened = ALBUM + it }
                            3 -> Groups(
                                all.groupBy { artistName(it) }.entries.sortedBy { it.key.lowercase() },
                                Icons.Outlined.Person,
                                bottom,
                                cover = CircleShape,
                                name = { artistName(it.first()) },
                                detail = { plural(R.plurals.music_tracks, it.size) },
                            ) { opened = ARTIST + it }
                            4 -> Folders(all, shownPath, now, bottom, onOpen = { path = it }, play)
                            else -> if (books.isEmpty()) {
                                Text(
                                    str(R.string.music_books_empty),
                                    style = MaterialTheme.typography.bodyLarge,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    textAlign = TextAlign.Center,
                                    modifier = Modifier.fillMaxWidth().padding(32.dp),
                                )
                            } else {
                                Groups(
                                    books.groupBy(Audiobooks::key).entries.sortedWith(compareBy(Audiobooks.NaturalOrder) { Audiobooks.title(it.value.first()) }),
                                    Icons.AutoMirrored.Outlined.MenuBook,
                                    bottom,
                                    cover = corners(10.dp),
                                    name = { Audiobooks.title(it.first()) },
                                    detail = { bookDetail(context, Audiobooks.key(it.first()), Audiobooks.chapters(it, Audiobooks.key(it.first()))) },
                                    lines = 2,
                                ) { opened = BOOK + it }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** How many of the songs added last the page of the recent ones shows. */
private const val RECENT_SHOWN = 100

/** The room the bar of what plays takes above the bar of the pages. */
internal val MUSIC_BAR_SPACE = 80.dp

/**
 * What plays, over the bar of the pages of every page of the home, until the music is stopped in
 * the player. Only once a music folder is chosen: [enabled].
 */
@Composable
internal fun MusicNowBar(enabled: Boolean, visible: Boolean, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val now by MusicPlayer.now.collectAsState()
    // Music left playing by an earlier visit shows at once.
    LaunchedEffect(enabled) { if (enabled) MusicPlayer.attach(context) }
    AnimatedVisibility(
        visible = visible && now.queued,
        enter = slideInVertically(spring(dampingRatio = 0.75f, stiffness = Spring.StiffnessMediumLow)) { it * 2 } + fadeIn(),
        exit = slideOutVertically { it * 2 } + fadeOut(),
        modifier = modifier,
    ) {
        NowBar(now)
    }
}

@Composable
private fun PlayButtons(list: List<Track>, play: (List<Track>, Int, Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        AppTonalButton(onClick = { play(list, 0, false) }, modifier = Modifier.weight(1f)) {
            Icon(Icons.Outlined.PlayArrow, contentDescription = null)
            Text(str(R.string.music_play), Modifier.padding(start = 8.dp))
        }
        AppTonalButton(onClick = { play(list, 0, true) }, modifier = Modifier.weight(1f)) {
            Icon(Icons.Outlined.Shuffle, contentDescription = null)
            Text(str(R.string.music_shuffle), Modifier.padding(start = 8.dp))
        }
        DownloadButton(list)
    }
}

@Composable
private fun Header(title: String, list: List<Track>, onBack: () -> Unit, play: (List<Track>, Int, Boolean) -> Unit) {
    Column {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 4.dp, end = 16.dp, top = 4.dp)) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = str(R.string.music_back)) }
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(plural(R.plurals.music_tracks, list.size), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        PlayButtons(list, play)
    }
}

/** Where the book was left, or how many chapters it has when it was not started yet. */
private fun bookDetail(context: Context, key: String, chapters: List<Track>): String {
    val saved = Audiobooks.saved(context, key)
    val index = saved?.let { (uri, _) -> chapters.indexOfFirst { it.uri == uri } } ?: -1
    return if (saved != null && index >= 0) str(R.string.audiobook_at, index + 1, duration(saved.second))
    else plural(R.plurals.audiobook_chapters, chapters.size)
}

/** The title of the book, a button that goes on from where it was left, and the download for when there is no network. */
@Composable
private fun BookHeader(key: String, chapters: List<Track>, onBack: () -> Unit) {
    val context = LocalContext.current
    val now by MusicPlayer.now.collectAsState()
    // Where the other devices of the account got to, from the home server.
    val changes by Audiobooks.changes.collectAsState()
    LaunchedEffect(key) { Audiobooks.pull(context.applicationContext) }
    // Read again as the chapter that plays changes.
    val detail = remember(key, chapters, now.uri, changes) { bookDetail(context, key, chapters) }
    val started = remember(key, now.uri, changes) { Audiobooks.saved(context, key) != null }
    Column {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 4.dp, end = 16.dp, top = 4.dp)) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = str(R.string.music_back)) }
            Column(Modifier.weight(1f)) {
                Text(chapters.firstOrNull()?.let(Audiobooks::title).orEmpty(), style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (chapters.isEmpty()) return@Column
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppTonalButton(onClick = { MusicPlayer.playBook(context, key, chapters) }, modifier = Modifier.weight(1f)) {
                Icon(Icons.Outlined.PlayArrow, contentDescription = null)
                Text(str(if (started) R.string.audiobook_resume else R.string.audiobook_listen), Modifier.padding(start = 8.dp))
            }
            DownloadButton(chapters)
        }
    }
}

@Composable
private fun Tracks(
    list: List<Track>,
    now: NowPlaying,
    bottom: PaddingValues,
    header: @Composable () -> Unit,
    play: (List<Track>, Int, Boolean) -> Unit,
    lines: Int = 1,
    book: String? = null,
) {
    val context = LocalContext.current
    // For an audiobook: the chapters listened to and where it was left, read again as the chapter that plays changes.
    val changes by Audiobooks.changes.collectAsState()
    val listened = remember(book, now.uri, now.playing, changes) { book?.let { Audiobooks.listened(context, it) }.orEmpty() }
    val saved = remember(book, now.uri, now.playing, changes) { book?.let { Audiobooks.saved(context, it) } }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = bottom) {
        item { header() }
        itemsIndexed(list, key = { _, t -> t.uri }) { i, track ->
            val current = track.uri == now.uri
            // How far into the chapter that plays, or the one where the book was left.
            val below: (@Composable () -> Unit)? = when {
                book == null -> null
                current -> { { val (position, length) = rememberProgress(now); ChapterBar(if (length > 0) position.toFloat() / length else 0f) } }
                saved != null && saved.first == track.uri && track.duration > 0 -> { { ChapterBar(saved.second.toFloat() / track.duration) } }
                else -> null
            }
            TrackRow(track, current, now.playing, Modifier.animateItem(), lines, listened = track.uri in listened, below = below) { play(list, i, false) }
        }
    }
}

@Composable
private fun ChapterBar(progress: Float) =
    LinearProgressIndicator(progress = { progress.coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))

@Composable
private fun TrackRow(
    track: Track,
    current: Boolean,
    playing: Boolean,
    modifier: Modifier = Modifier,
    lines: Int = 1,
    listened: Boolean = false,
    below: (@Composable () -> Unit)? = null,
    onClick: () -> Unit,
) {
    val color by animateColorAsState(if (current) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface, label = "track")
    ListItem(
        headlineContent = { Text(track.title, color = color, maxLines = lines, overflow = TextOverflow.Ellipsis) },
        supportingContent = {
            Column {
                Text("${artistName(track)} · ${track.album}", maxLines = 1, overflow = TextOverflow.Ellipsis)
                below?.invoke()
            }
        },
        leadingContent = {
            // The picture of the song, with the dancing bars over it while it is the one that plays.
            Box(contentAlignment = Alignment.Center) {
                Cover(track.uri, Icons.Outlined.MusicNote, corners(10.dp))
                AnimatedVisibility(current, enter = fadeIn(), exit = fadeOut()) {
                    Box(
                        Modifier.size(48.dp).clip(corners(10.dp)).background(Color.Black.copy(alpha = 0.45f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Equalizer(playing, Color.White)
                    }
                }
            }
        },
        trailingContent = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (listened) {
                    Icon(Icons.Outlined.CheckCircle, contentDescription = str(R.string.audiobook_listened),
                        tint = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(end = 8.dp).size(18.dp))
                }
                if (track.uri in MusicDownloads.downloaded.collectAsState().value) {
                    Icon(Icons.Outlined.DownloadDone, contentDescription = str(R.string.music_downloaded),
                        tint = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(end = 8.dp).size(18.dp))
                }
                if (track.duration > 0) Text(duration(track.duration))
                QueueMenu(track)
            }
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = modifier.clickable(onClick = onClick),
    )
}

/**
 * Downloads the songs of [list] of the home server that are not yet on the phone. While downloading,
 * a ring shows how far it has gone and a tap stops it; once all are on the phone, a tap takes them off.
 */
@Composable
private fun DownloadButton(list: List<Track>) {
    val context = LocalContext.current
    val server by MusicLibrary.server.collectAsState()
    val downloaded by MusicDownloads.downloaded.collectAsState()
    val waiting by MusicDownloads.waiting.collectAsState()
    val progress by MusicDownloads.progress.collectAsState()
    if (!server || list.isEmpty()) return
    val all = list.all { it.uri in downloaded }
    when {
        waiting > 0 -> IconButton(onClick = { MusicDownloads.stop(context) }) {
            Box(contentAlignment = Alignment.Center) {
                CircularProgressIndicator(progress = { progress }, modifier = Modifier.size(32.dp), strokeWidth = 3.dp)
                Icon(Icons.Outlined.Stop, contentDescription = str(R.string.music_download_stop), modifier = Modifier.size(18.dp))
            }
        }
        all -> IconButton(onClick = { MusicDownloads.remove(context, list) }) {
            Icon(Icons.Outlined.DownloadDone, contentDescription = str(R.string.music_remove_downloads), tint = MaterialTheme.colorScheme.primary)
        }
        else -> IconButton(onClick = { MusicDownloads.download(context, list) }) {
            Icon(Icons.Outlined.Download, contentDescription = str(R.string.music_download))
        }
    }
}

/** Plays a song after the one that plays, or at the end of the queue. */
@Composable
private fun QueueMenu(track: Track) {
    val context = LocalContext.current
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { open = true }) {
            Icon(Icons.Outlined.MoreVert, contentDescription = str(R.string.music_more), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(
                text = { Text(str(R.string.music_play_next)) },
                leadingIcon = { Icon(Icons.AutoMirrored.Outlined.PlaylistPlay, contentDescription = null) },
                onClick = {
                    open = false
                    MusicPlayer.enqueue(context, track, next = true)
                    Toast.makeText(context, str(R.string.music_queued_next, track.title), Toast.LENGTH_SHORT).show()
                },
            )
            DropdownMenuItem(
                text = { Text(str(R.string.music_add_queue)) },
                leadingIcon = { Icon(Icons.AutoMirrored.Outlined.QueueMusic, contentDescription = null) },
                onClick = {
                    open = false
                    MusicPlayer.enqueue(context, track, next = false)
                    Toast.makeText(context, str(R.string.music_queued, track.title), Toast.LENGTH_SHORT).show()
                },
            )
            if (track.uri.startsWith("http") && track.uri !in MusicDownloads.downloaded.value) {
                DropdownMenuItem(
                    text = { Text(str(R.string.music_download)) },
                    leadingIcon = { Icon(Icons.Outlined.Download, contentDescription = null) },
                    onClick = {
                        open = false
                        MusicDownloads.download(context, listOf(track))
                    },
                )
            }
            if (track.uri in MusicDownloads.downloaded.value) {
                DropdownMenuItem(
                    text = { Text(str(R.string.music_remove_downloads)) },
                    leadingIcon = { Icon(Icons.Outlined.DownloadDone, contentDescription = null) },
                    onClick = {
                        open = false
                        MusicDownloads.remove(context, listOf(track))
                    },
                )
            }
        }
    }
}

/** The picture of an album, from the file of [uri], or [icon] while it is read or when it has none. */
@Composable
private fun Cover(uri: String, icon: ImageVector, shape: Shape) {
    val context = LocalContext.current
    val image by produceState(Covers.cached(uri)?.asImageBitmap(), uri) {
        value = Covers.load(context, uri)?.asImageBitmap()
    }
    Box(
        Modifier.size(48.dp).clip(shape).background(MaterialTheme.colorScheme.surfaceContainerHighest),
        contentAlignment = Alignment.Center,
    ) {
        Crossfade(image, label = "cover") { picture ->
            if (picture != null) {
                Image(picture, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            } else {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

/** The pictures held in the songs, read once and kept small while the app is open. */
private object Covers {
    private const val SIZE = 144
    private val found = object : LruCache<String, Bitmap>(12 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }
    private val none = java.util.Collections.synchronizedSet(HashSet<String>())

    fun cached(uri: String): Bitmap? = found.get(uri)

    suspend fun load(context: Context, uri: String): Bitmap? = withContext(Dispatchers.IO) {
        found.get(uri)?.let { return@withContext it }
        if (uri in none) return@withContext null
        val remote = uri.startsWith("http")
        val local = if (remote) MusicDownloads.local(context, uri)?.let { Uri.fromFile(it) } else Uri.parse(uri)
        val bytes = if (local == null) {
            Uri.parse(uri).getQueryParameter("path")?.let { MusicDownloads.fetch(ServerSync.coverUrl(it)) }
        } else runCatching {
            val retriever = MediaMetadataRetriever()
            try {
                retriever.setDataSource(context, local)
                retriever.embeddedPicture
            } finally {
                retriever.release()
            }
        }.getOrNull()
        val bitmap = bytes?.let { small(it) }
        if (bitmap == null) none += uri else found.put(uri, bitmap)
        bitmap
    }

    private fun small(bytes: ByteArray): Bitmap? = runCatching {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= SIZE && bounds.outHeight / (sample * 2) >= SIZE) sample *= 2
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }.getOrNull()
}

/** Three bars that dance while the music plays, and rest when it is paused. */
@Composable
private fun Equalizer(playing: Boolean, color: Color) {
    val transition = rememberInfiniteTransition(label = "equalizer")
    Row(Modifier.size(24.dp), horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.Bottom) {
        for (i in 0 until 3) {
            val dance by transition.animateFloat(
                0.25f, 1f, infiniteRepeatable(tween(380 + i * 130), RepeatMode.Reverse), label = "bar $i",
            )
            val rest by animateFloatAsState(if (playing) 1f else 0f, label = "rest $i")
            val height = 0.3f + (dance - 0.3f).coerceAtLeast(0f) * rest
            Box(Modifier.width(5.dp).fillMaxHeight(height).clip(corners(2.dp)).background(color))
        }
    }
}

/** 5:07, or from an hour on 10:43:05: long audiobooks read in hours, not in hundreds of minutes. */
internal fun duration(ms: Long): String {
    val s = ms / 1000
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

@Composable
private fun Groups(
    groups: List<Map.Entry<String, List<Track>>>,
    icon: ImageVector,
    bottom: PaddingValues,
    cover: Shape? = null,
    name: (List<Track>) -> String,
    detail: (List<Track>) -> String,
    lines: Int = 1,
    onOpen: (String) -> Unit,
) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = bottom) {
        groupItems(groups, icon, { _, list -> name(list) }, detail, onOpen, cover, lines)
    }
}

private fun LazyListScope.groupItems(
    groups: List<Map.Entry<String, List<Track>>>,
    icon: ImageVector,
    name: (key: String, List<Track>) -> String,
    detail: (List<Track>) -> String,
    onOpen: (String) -> Unit,
    cover: Shape? = null,
    lines: Int = 1,
) {
    items(groups, key = { icon.name + it.key }) { (key, list) ->
        ListItem(
            headlineContent = { Text(name(key, list), maxLines = lines, overflow = TextOverflow.Ellipsis) },
            supportingContent = { Text(detail(list), maxLines = 1, overflow = TextOverflow.Ellipsis) },
            leadingContent = {
                // The picture held in the first song of the album or of the artist, when there is one.
                if (cover != null) {
                    Cover(list.first().uri, icon, cover)
                } else {
                    Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            },
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
            modifier = Modifier.animateItem().clickable { onOpen(key) },
        )
    }
}

@Composable
private fun Folders(
    all: List<Track>,
    path: String,
    now: NowPlaying,
    bottom: PaddingValues,
    onOpen: (String) -> Unit,
    play: (List<Track>, Int, Boolean) -> Unit,
) {
    val prefix = if (path.isEmpty()) "" else "$path/"
    val inside = all.filter { it.folder == path || it.folder.startsWith(prefix) }
        .sortedWith(compareBy({ it.folder.lowercase() }, { it.disc }, { it.number }, { it.title.lowercase() }))
    val here = inside.filter { it.folder == path }
    val subfolders = inside.filter { it.folder != path }
        .groupBy { prefix + it.folder.removePrefix(prefix).substringBefore('/') }
        .entries.sortedBy { it.key.lowercase() }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = bottom) {
        item {
            Column {
                if (path.isNotEmpty()) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 4.dp, end = 16.dp, top = 4.dp)) {
                        IconButton(onClick = { onOpen(path.substringBeforeLast('/', "")) }) {
                            Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = str(R.string.music_back))
                        }
                        Text(path.substringAfterLast('/'), style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                PlayButtons(inside, play)
            }
        }
        groupItems(subfolders, Icons.Outlined.Folder, { key, _ -> key.substringAfterLast('/') }, { plural(R.plurals.music_tracks, it.size) }, onOpen)
        itemsIndexed(here, key = { _, t -> t.uri }) { i, track ->
            TrackRow(track, track.uri == now.uri, now.playing, Modifier.animateItem()) { play(here, i, false) }
        }
    }
}

/** What the search finds among the artists, albums, folders and songs, each under its heading. */
@Composable
private fun SearchResults(
    all: List<Track>,
    query: String,
    now: NowPlaying,
    bottom: PaddingValues,
    play: (List<Track>, Int, Boolean) -> Unit,
    onArtist: (String) -> Unit,
    onAlbum: (String) -> Unit,
    onFolder: (String) -> Unit,
) {
    val artists = all.groupBy { artistName(it) }.entries.filter { SettingsSearch.matches(query, it.key) }.sortedBy { it.key.lowercase() }
    val albums = all.groupBy { it.albumKey }.entries.filter { SettingsSearch.matches(query, it.value.first().album) }
        .sortedBy { it.value.first().album.lowercase() }
    // Every folder, also those that hold only other folders, by its own name.
    val folders = all.flatMap { t ->
        val parts = t.folder.split('/').filter { it.isNotEmpty() }
        parts.indices.map { parts.take(it + 1).joinToString("/") to t }
    }.groupBy({ it.first }, { it.second }).entries
        .filter { SettingsSearch.matches(query, it.key.substringAfterLast('/')) }.sortedBy { it.key.lowercase() }
    val songs = all.filter { SettingsSearch.matches(query, it.title) }.sortedBy { it.title.lowercase() }

    LazyColumn(Modifier.fillMaxSize(), contentPadding = bottom) {
        fun heading(label: Int) = item(key = "heading $label") {
            Text(
                str(label),
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.animateItem().padding(start = 16.dp, top = 16.dp, bottom = 4.dp),
            )
        }
        if (artists.isNotEmpty()) {
            heading(R.string.music_artists)
            groupItems(artists, Icons.Outlined.Person, { key, _ -> key }, { plural(R.plurals.music_tracks, it.size) }, onArtist)
        }
        if (albums.isNotEmpty()) {
            heading(R.string.music_albums)
            groupItems(albums, Icons.Outlined.Album, { _, list -> list.first().album }, { "${artistName(it.first())} · ${plural(R.plurals.music_tracks, it.size)}" }, onAlbum)
        }
        if (folders.isNotEmpty()) {
            heading(R.string.music_folders)
            groupItems(folders, Icons.Outlined.Folder, { key, _ -> key.substringAfterLast('/') }, { plural(R.plurals.music_tracks, it.size) }, onFolder)
        }
        if (songs.isNotEmpty()) {
            heading(R.string.music_songs)
            itemsIndexed(songs, key = { _, t -> "song " + t.uri }) { i, track ->
                TrackRow(track, track.uri == now.uri, now.playing, Modifier.animateItem()) { play(songs, i, false) }
            }
        }
        if (artists.isEmpty() && albums.isEmpty() && folders.isEmpty() && songs.isEmpty()) {
            item(key = "none") {
                Text(
                    str(R.string.music_no_results),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(32.dp),
                )
            }
        }
    }
}

/**
 * The picture of the track, decoded once per picture: every update from the player brings a new copy
 * of the same bytes, so they are told apart by their content, or the cover would fade at each one.
 */
@Composable
private fun rememberArtwork(bytes: ByteArray?): ImageBitmap? =
    remember(bytes?.contentHashCode()) { bytes?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }.getOrNull() } }

@Composable
private fun Artwork(now: NowPlaying, corner: Dp, modifier: Modifier = Modifier) {
    val picture = rememberArtwork(now.artwork)
    Crossfade(picture, modifier.clip(corners(corner)), label = "artwork") { image ->
        if (image != null) {
            Image(image, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        } else {
            // Nothing has no gradients: a flat raised surface and the dot matrix.
            val nothing = LocalNothing.current
            Box(
                if (nothing) Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceContainerHigh).background(nothingDots())
                else Modifier.fillMaxSize().background(
                    Brush.linearGradient(listOf(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.tertiaryContainer)),
                ),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.Outlined.MusicNote,
                    contentDescription = null,
                    tint = if (nothing) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.fillMaxSize(0.4f),
                )
            }
        }
    }
}

/**
 * A swipe across changes song: to the left the next one, to the right the one before. Far enough
 * or fast enough, what is swiped leaves on that side and comes back from the other with the new song;
 * otherwise it springs back.
 */
@Composable
private fun Modifier.swipeToSkip(): Modifier {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var offset by remember { mutableFloatStateOf(0f) }
    var width by remember { mutableIntStateOf(0) }
    return this
        .onSizeChanged { width = it.width }
        .draggable(
            rememberDraggableState { delta -> offset += delta },
            Orientation.Horizontal,
            onDragStopped = { speed ->
                val side = when {
                    offset < -width / 4f || speed < -1500f -> -1f
                    offset > width / 4f || speed > 1500f -> 1f
                    else -> 0f
                }
                scope.launch {
                    if (side != 0f) {
                        animate(offset, side * width, animationSpec = tween(140)) { v, _ -> offset = v }
                        if (side < 0f) MusicPlayer.next(context) else MusicPlayer.previousTrack(context)
                        offset = -side * width
                    }
                    animate(offset, 0f, animationSpec = spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessMediumLow)) { v, _ -> offset = v }
                }
            },
        )
        .graphicsLayer {
            translationX = offset
            alpha = if (width > 0) 1f - (abs(offset) / width).coerceAtMost(0.7f) else 1f
        }
}

/** Where the track is, and how long it is, read again twice a second while it plays. */
@Composable
private fun rememberProgress(now: NowPlaying): Pair<Long, Long> {
    var position by remember { mutableLongStateOf(MusicPlayer.position()) }
    var length by remember { mutableLongStateOf(MusicPlayer.duration()) }
    LaunchedEffect(now.uri, now.playing) {
        while (true) {
            position = MusicPlayer.position()
            length = MusicPlayer.duration()
            if (!now.playing) break
            delay(500)
        }
    }
    return position to length
}

@Composable
private fun PlayPauseIcon(playing: Boolean, modifier: Modifier = Modifier) {
    AnimatedContent(
        playing,
        transitionSpec = { (scaleIn(spring(dampingRatio = 0.6f)) + fadeIn()) togetherWith (scaleOut() + fadeOut()) },
        label = "play pause",
    ) {
        Icon(
            if (it) Icons.Outlined.Pause else Icons.Outlined.PlayArrow,
            contentDescription = str(if (it) R.string.music_pause else R.string.music_play),
            modifier = modifier,
        )
    }
}

/** What plays now, over the bottom bar, with its controls; a touch opens it on the whole screen. */
@Composable
private fun NowBar(now: NowPlaying) {
    val context = LocalContext.current
    val (position, length) = rememberProgress(now)
    val progress by animateFloatAsState(if (length > 0) position.toFloat() / length else 0f, label = "progress")
    val skeuo = LocalSkeuo.current
    val metro = LocalMetro.current
    // A panel of the skeuomorphic look; in Modern UI a flat gray strip that tilts under the finger.
    Surface(
        shape = corners(if (skeuo) 14.dp else 24.dp),
        color = when {
            skeuo -> Color.Transparent
            metro -> MaterialTheme.colorScheme.surfaceContainerHigh
            else -> MaterialTheme.colorScheme.secondaryContainer
        },
        shadowElevation = if (skeuo || metro) 0.dp else 6.dp,
        modifier = Modifier
            .fillMaxWidth()
            .swipeToSkip()
            .then(if (skeuo) Modifier.skeuoRaised(RoundedCornerShape(14.dp), elevation = 6.dp) else if (metro) Modifier.metroTilt() else Modifier)
            .clip(corners(if (skeuo) 14.dp else 24.dp))
            .clickable { musicExpanded.value = true },
    ) {
        Column {
            Row(Modifier.padding(start = 8.dp, end = 4.dp, top = 8.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Artwork(now, 14.dp, Modifier.size(48.dp))
                AnimatedContent(
                    now.title to now.artist,
                    transitionSpec = { (slideInVertically { it } + fadeIn()) togetherWith (slideOutVertically { -it } + fadeOut()) },
                    label = "now title",
                    modifier = Modifier.weight(1f).padding(start = 12.dp),
                ) { (title, artist) ->
                    Column {
                        Text(title, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (artist.isNotEmpty()) {
                            Text(artist, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                IconButton(onClick = { MusicPlayer.previous(context) }) {
                    Icon(Icons.Outlined.SkipPrevious, contentDescription = str(R.string.music_previous))
                }
                IconButton(onClick = { MusicPlayer.toggle(context) }) { PlayPauseIcon(now.playing) }
                IconButton(onClick = { MusicPlayer.next(context) }) {
                    Icon(Icons.Outlined.SkipNext, contentDescription = str(R.string.music_next))
                }
            }
            // How far the track has gone, as a thin line along the bottom.
            Box(Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 6.dp).height(3.dp).clip(CircleShape).background(MaterialTheme.colorScheme.onSecondaryContainer.copy(alpha = 0.15f))) {
                Box(Modifier.fillMaxWidth(progress.coerceIn(0f, 1f)).fillMaxHeight().clip(CircleShape).background(MaterialTheme.colorScheme.primary))
            }
        }
    }
}

/** The player on the whole screen, as music apps have it: a drag down or back closes it. */
@Composable
internal fun MusicFullScreen() {
    val open by musicExpanded.collectAsState()
    val now by MusicPlayer.now.collectAsState()
    LaunchedEffect(now.queued) { if (!now.queued) musicExpanded.value = false }
    AnimatedVisibility(
        visible = open && now.queued,
        enter = slideInVertically(spring(dampingRatio = 0.85f, stiffness = Spring.StiffnessMediumLow)) { it } + fadeIn(),
        exit = slideOutVertically(spring(stiffness = Spring.StiffnessMedium)) { it } + fadeOut(),
    ) {
        val context = LocalContext.current
        val scope = rememberCoroutineScope()
        val close = { musicExpanded.value = false }
        BackHandler(onBack = close)
        val drag = remember { Animatable(0f) }
        val colors = MaterialTheme.colorScheme
        var queueOpen by remember { mutableStateOf(false) }
        if (queueOpen) QueueSheet(now, onDismiss = { queueOpen = false })
        val sleepAt by MusicPlayer.sleepAt.collectAsState()
        var sleepOpen by remember { mutableStateOf(false) }
        if (sleepOpen) SleepDialog(sleepAt != null, onDismiss = { sleepOpen = false })
        Box(
            Modifier
                .fillMaxSize()
                .offset { IntOffset(0, drag.value.roundToInt()) }
                .draggable(
                    rememberDraggableState { delta -> scope.launch { drag.snapTo((drag.value + delta).coerceAtLeast(0f)) } },
                    Orientation.Vertical,
                    onDragStopped = { speed ->
                        if (drag.value > 280f || speed > 2500f) {
                            close()
                            drag.snapTo(0f)
                        } else {
                            drag.animateTo(0f, spring(dampingRatio = 0.7f))
                        }
                    },
                )
                .then(
                    when {
                        // The table of the skeuomorphic look, the bare black or white of Modern UI.
                        LocalSkeuo.current || LocalDueffe.current -> Modifier.screenTexture()
                        LocalMetro.current -> Modifier.background(colors.background)
                        else -> Modifier.background(Brush.verticalGradient(listOf(colors.secondaryContainer, colors.surface, colors.surface)))
                    },
                ),
        ) {
            Column(
                Modifier.fillMaxSize().systemBarsPadding().padding(horizontal = 24.dp, vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = close) {
                        Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = str(R.string.music_close))
                    }
                    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            str(R.string.music_now_playing).let { if (LocalMetro.current) it.lowercase() else it },
                            style = if (LocalMetro.current) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleSmall,
                            textAlign = TextAlign.Center,
                        )
                        sleepAt?.let {
                            Text(str(R.string.music_sleep_until, clock(it)), style = MaterialTheme.typography.labelSmall, color = colors.primary)
                        }
                    }
                    // The volume of an audiobook can go up to 200%.
                    if (now.book != null) {
                        val boost by MusicPlayer.boost.collectAsState()
                        val icon = @Composable {
                            Icon(
                                Icons.AutoMirrored.Outlined.VolumeUp,
                                contentDescription = str(R.string.audiobook_boost_level, boost),
                                tint = if (boost > 100) colors.primary else LocalContentColor.current,
                            )
                        }
                        // Boosted, the percentage sits next to the icon, where it is read in full.
                        if (boost > 100) TextButton(
                            onClick = { MusicPlayer.cycleBoost(context) },
                            contentPadding = PaddingValues(horizontal = 8.dp),
                        ) {
                            icon()
                            Spacer(Modifier.width(4.dp))
                            Text("$boost%", style = MaterialTheme.typography.labelLarge, color = colors.primary)
                        } else IconButton(onClick = { MusicPlayer.cycleBoost(context) }) { icon() }
                    }
                    IconButton(onClick = { sleepOpen = true }) {
                        Icon(
                            Icons.Outlined.Bedtime,
                            contentDescription = str(R.string.music_sleep),
                            tint = if (sleepAt != null) colors.primary else LocalContentColor.current,
                        )
                    }
                    IconButton(onClick = { queueOpen = true }) {
                        Icon(Icons.AutoMirrored.Outlined.QueueMusic, contentDescription = str(R.string.music_queue))
                    }
                    // Stopped, the queue is emptied and the bar of the music leaves every page.
                    IconButton(onClick = { MusicPlayer.stop(context) }) {
                        Icon(Icons.Outlined.Stop, contentDescription = str(R.string.music_stop))
                    }
                }
                Spacer(Modifier.weight(1f))
                // The cover breathes out while the music plays and draws back when it is paused.
                val scale by animateFloatAsState(
                    if (now.playing) 1f else 0.86f,
                    spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow),
                    label = "cover",
                )
                val lift by animateDpAsState(if (now.playing) 24.dp else 6.dp, label = "cover shadow")
                Artwork(
                    now,
                    28.dp,
                    Modifier
                        .widthIn(max = 420.dp)
                        .fillMaxWidth()
                        .aspectRatio(1f)
                        .swipeToSkip()
                        .graphicsLayer { scaleX = scale; scaleY = scale }
                        .shadow(if (LocalMetro.current) 0.dp else lift, corners(28.dp))
                        .lookGlass(corners(28.dp)),
                )
                Spacer(Modifier.weight(1f))
                AnimatedContent(
                    now.uri,
                    transitionSpec = {
                        (slideInHorizontally(spring(stiffness = Spring.StiffnessMediumLow)) { it / 3 } + fadeIn())
                            .togetherWith(slideOutHorizontally { -it / 3 } + fadeOut())
                    },
                    label = "full title",
                ) {
                    Column(Modifier.fillMaxWidth()) {
                        Text(now.title, style = MaterialTheme.typography.headlineSmall, maxLines = 1, modifier = Modifier.basicMarquee())
                        Text(
                            listOf(now.artist, now.album).filter { it.isNotEmpty() }.joinToString(" · "),
                            style = MaterialTheme.typography.bodyLarge,
                            color = colors.onSurfaceVariant,
                            maxLines = 1,
                            modifier = Modifier.basicMarquee(),
                        )
                    }
                }
                Spacer(Modifier.height(16.dp))
                val (position, length) = rememberProgress(now)
                // While the thumb is dragged it shows where it is, not where the music is.
                var seeking by remember { mutableStateOf<Float?>(null) }
                var dragged by remember { mutableFloatStateOf(0f) }
                AppSlider(
                    value = seeking ?: if (length > 0) position.toFloat() / length else 0f,
                    onValueChange = { seeking = it; dragged = it },
                    onValueChangeFinished = {
                        MusicPlayer.seekTo(context, (dragged * length).toLong())
                        seeking = null
                    },
                    enabled = length > 0,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(Modifier.fillMaxWidth()) {
                    Text(duration(seeking?.let { (it * length).toLong() } ?: position), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                    Spacer(Modifier.weight(1f))
                    Text(duration(length), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                }
                Spacer(Modifier.height(16.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    // An audiobook is not mixed nor repeated: its side buttons move five seconds instead.
                    if (now.book != null) {
                        IconButton(onClick = { MusicPlayer.skip(context, -5_000) }) {
                            Icon(Icons.Outlined.Replay5, contentDescription = str(R.string.music_back5))
                        }
                    } else IconButton(onClick = { MusicPlayer.setShuffle(context, !now.shuffle) }) {
                        val tint by animateColorAsState(if (now.shuffle) colors.primary else colors.onSurfaceVariant, label = "shuffle")
                        Icon(Icons.Outlined.Shuffle, contentDescription = str(R.string.music_shuffle), tint = tint)
                    }
                    val metro = LocalMetro.current
                    val skeuo = LocalSkeuo.current
                    // Modern UI: the round buttons of the music of Windows Phone, a ring around each icon.
                    val ring = if (metro) Modifier.border(2.dp, colors.onSurface, CircleShape) else Modifier
                    // The skeuomorphic look: ivory keys around the gel one in the middle.
                    val key = if (skeuo) Modifier.skeuoRaised(CircleShape, elevation = 2.dp) else Modifier
                    IconButton(onClick = { MusicPlayer.previous(context) }, modifier = Modifier.size(64.dp).then(ring).then(key)) {
                        Icon(Icons.Outlined.SkipPrevious, contentDescription = str(R.string.music_previous), modifier = Modifier.size(if (metro || skeuo) 32.dp else 40.dp))
                    }
                    // A circle while paused, a softer square while playing.
                    val corner by animateDpAsState(if (now.playing) 28.dp else 44.dp, spring(dampingRatio = 0.6f), label = "play shape")
                    val playShape = if (metro || skeuo) CircleShape else RoundedCornerShape(corner)
                    Surface(
                        shape = playShape,
                        color = if (skeuo) Color.Transparent else colors.primary,
                        contentColor = if (skeuo || metro) Color.White else colors.onPrimary,
                        modifier = Modifier
                            .size(88.dp)
                            .then(if (skeuo) Modifier.skeuoRaised(CircleShape, lit = true, elevation = 6.dp) else if (metro) Modifier.metroTilt() else Modifier)
                            .clip(playShape)
                            .clickable { MusicPlayer.toggle(context) },
                    ) {
                        Box(contentAlignment = Alignment.Center) { PlayPauseIcon(now.playing, Modifier.size(44.dp)) }
                    }
                    IconButton(onClick = { MusicPlayer.next(context) }, modifier = Modifier.size(64.dp).then(ring).then(key)) {
                        Icon(Icons.Outlined.SkipNext, contentDescription = str(R.string.music_next), modifier = Modifier.size(if (metro || skeuo) 32.dp else 40.dp))
                    }
                    if (now.book != null) {
                        IconButton(onClick = { MusicPlayer.skip(context, 5_000) }) {
                            Icon(Icons.Outlined.Forward5, contentDescription = str(R.string.music_forward5))
                        }
                    } else IconButton(onClick = { MusicPlayer.cycleRepeat(context) }) {
                        val tint by animateColorAsState(if (now.repeat != Player.REPEAT_MODE_OFF) colors.primary else colors.onSurfaceVariant, label = "repeat")
                        Icon(
                            if (now.repeat == Player.REPEAT_MODE_ONE) Icons.Outlined.RepeatOne else Icons.Outlined.Repeat,
                            contentDescription = str(R.string.music_repeat),
                            tint = tint,
                        )
                    }
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }
}

private val SLEEP_MINUTES = listOf(15, 30, 45, 60, 90, 120)

/** The sleep timer: after how long the music pauses by itself, or no timer once one is set. */
@Composable
private fun SleepDialog(active: Boolean, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val choices = SLEEP_MINUTES.map { str(R.string.music_sleep_minutes, it) to null } +
        if (active) listOf(str(R.string.music_sleep_off) to null) else emptyList()
    ListDialog(str(R.string.music_sleep), choices, onDismiss = onDismiss) { i ->
        MusicPlayer.setSleep(context, SLEEP_MINUTES.getOrNull(i))
        onDismiss()
    }
}

/** The folder of the music, with its subfolders, chosen with the file picker of the phone. */
@Composable
internal fun MusicSettings() {
    val context = LocalContext.current
    val folder by MusicLibrary.folder.collectAsState()
    val tracks by MusicLibrary.tracks.collectAsState()
    val scanning by MusicLibrary.scanning.collectAsState()
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) MusicLibrary.choose(context, uri)
    }
    val server by MusicLibrary.server.collectAsState()
    if (ServerSync.active) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
            Text(str(R.string.music_source), style = MaterialTheme.typography.labelLarge)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AppFilterChip(selected = !server, onClick = { if (server) MusicLibrary.useServer(context, false) }, label = { Text(str(R.string.music_source_phone)) })
                AppFilterChip(selected = server, onClick = { if (!server) MusicLibrary.useServer(context, true) }, label = { Text(str(R.string.music_source_server)) })
            }
        }
    }
    if (server && ServerSync.active) {
        val downloaded by MusicDownloads.downloaded.collectAsState()
        val size by produceState(0L, downloaded) { value = withContext(Dispatchers.IO) { MusicDownloads.size(context) } }
        Setting(
            title = str(R.string.music_rescan),
            text = if (scanning) str(R.string.music_reading) else str(R.string.music_source_server_text) + "\n" + plural(R.plurals.music_tracks, tracks.orEmpty().size),
            onClick = if (scanning) null else ({ MusicLibrary.refresh(context) }),
        )
        UploadSetting(R.string.music_upload, R.string.music_upload_text, R.string.music_upload_files, R.string.music_upload_folder)
        val waiting by MusicDownloads.waiting.collectAsState()
        val progress by MusicDownloads.progress.collectAsState()
        if (waiting > 0) {
            Setting(
                title = str(R.string.music_download_stop),
                text = str(R.string.music_download_progress, Math.round(progress * 100), waiting),
                onClick = { MusicDownloads.stop(context) },
            )
            LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp))
        } else {
            Setting(title = str(R.string.music_download_all), onClick = { MusicDownloads.download(context, tracks.orEmpty()) })
        }
        if (downloaded.isNotEmpty()) {
            Setting(
                title = str(R.string.music_downloads_delete),
                text = str(R.string.music_downloads, downloaded.size, android.text.format.Formatter.formatShortFileSize(context, size)),
                onClick = { MusicDownloads.deleteAll(context) },
            )
        }
        AudiobookSettings(server = true)
        return
    }
    // "primary:Music/Rock" is shown as "Music/Rock".
    val name = folder?.let { runCatching { DocumentsContract.getTreeDocumentId(Uri.parse(it)).substringAfter(':') }.getOrNull() }
    Setting(
        title = str(R.string.music_folder),
        text = when {
            folder == null -> str(R.string.music_folder_none)
            name.isNullOrEmpty() -> str(R.string.music_folder_root)
            else -> name
        },
        onClick = { pick.launch(folder?.let(Uri::parse)) },
    )
    if (folder != null) {
        Setting(
            title = str(R.string.music_rescan),
            text = if (scanning) str(R.string.music_reading) else plural(R.plurals.music_tracks, tracks.orEmpty().size),
            onClick = if (scanning) null else ({ MusicLibrary.refresh(context) }),
        )
        Setting(title = str(R.string.music_folder_remove), onClick = { MusicLibrary.choose(context, null) })
        AudiobookSettings(server = false)
    }
}

/**
 * A setting that sends songs of the phone to the home server, chosen one by one or as a whole folder,
 * into the folder [under] of the account ("" for its top).
 */
@Composable
private fun UploadSetting(title: Int, text: Int, files: Int, folder: Int, under: String = "") {
    val context = LocalContext.current
    val uploading by MusicUploads.progress.collectAsState()
    val pickSongs = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) MusicUploads.uploadFiles(context, uris, under)
    }
    val pickFolder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) MusicUploads.uploadFolder(context, uri, under)
    }
    var asking by rememberSaveable { mutableStateOf(false) }
    Setting(
        title = str(title),
        text = uploading?.let { (done, total) -> str(R.string.music_uploading, done, total) } ?: str(text),
        onClick = if (uploading != null) null else ({ asking = true }),
    )
    if (asking) {
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text(str(title)) },
            text = {
                Column {
                    Text(str(text), modifier = Modifier.padding(bottom = 8.dp))
                    Setting(title = str(files), onClick = {
                        asking = false
                        pickSongs.launch(arrayOf("audio/*"))
                    })
                    Setting(title = str(folder), onClick = {
                        asking = false
                        pickFolder.launch(null)
                    })
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { asking = false }) { Text(str(R.string.cancel)) } },
        )
    }
}

/**
 * Where the audiobooks go and whether that folder is there, read again with a tap; from the home
 * server they are also uploaded and downloaded from here.
 */
@Composable
private fun AudiobookSettings(server: Boolean) {
    val context = LocalContext.current
    val tracks by MusicLibrary.tracks.collectAsState()
    val scanning by MusicLibrary.scanning.collectAsState()
    val found by MusicLibrary.audiobooksFolder.collectAsState()
    val books = tracks.orEmpty().filter(Audiobooks::isBook)
    val count = books.map(Audiobooks::key).distinct().size
    Text(
        str(R.string.music_books),
        style = MaterialTheme.typography.labelLarge,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp),
    )
    Text(
        str(if (server) R.string.audiobooks_help_server else R.string.audiobooks_help_phone),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
    )
    Setting(
        title = str(R.string.audiobooks_check),
        text = when {
            scanning -> str(R.string.music_reading)
            count > 0 -> plural(R.plurals.audiobooks_found, count)
            found == true -> str(R.string.audiobooks_found_empty)
            found == false -> str(if (server) R.string.audiobooks_missing_server else R.string.audiobooks_missing_phone)
            else -> str(R.string.audiobooks_check_tap)
        },
        onClick = if (scanning) null else ({ MusicLibrary.refresh(context) }),
    )
    if (!server) return
    UploadSetting(
        R.string.audiobooks_upload, R.string.audiobooks_upload_text,
        R.string.audiobooks_upload_files, R.string.audiobooks_upload_folder, under = Audiobooks.FOLDER + "/",
    )
    if (books.isNotEmpty() && MusicDownloads.waiting.collectAsState().value == 0) {
        Setting(title = str(R.string.audiobooks_download_all), onClick = { MusicDownloads.download(context, books) })
    }
}

/** What plays after this song: a touch plays one at once, the cross takes it away. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun QueueSheet(now: NowPlaying, onDismiss: () -> Unit) {
    val context = LocalContext.current
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Text(
            str(R.string.music_queue),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.padding(start = 24.dp, end = 24.dp, bottom = 8.dp),
        )
        if (now.upcoming.isEmpty()) {
            Text(
                str(R.string.music_queue_empty),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 24.dp),
            )
        }
        LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
            items(now.upcoming, key = { it.index }) { entry ->
                ListItem(
                    headlineContent = { Text(entry.title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    supportingContent = if (entry.artist.isNotEmpty()) ({ Text(entry.artist, maxLines = 1, overflow = TextOverflow.Ellipsis) }) else null,
                    leadingContent = { Icon(Icons.Outlined.MusicNote, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                    trailingContent = {
                        IconButton(onClick = { MusicPlayer.remove(context, entry.index) }) {
                            Icon(Icons.Outlined.Close, contentDescription = str(R.string.music_remove))
                        }
                    },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                    modifier = Modifier.animateItem().clickable { MusicPlayer.playAt(context, entry.index) },
                )
            }
        }
    }
}
