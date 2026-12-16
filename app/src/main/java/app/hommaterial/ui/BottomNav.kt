package app.hommaterial.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.LibraryMusic
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.LibraryMusic
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.hommaterial.R
import app.hommaterial.music.MusicPlayer
import app.hommaterial.str

/**
 * The pages of the app the bottom bar moves between: the home and, once the folder of the music is
 * chosen, the music ([TAB_MUSIC]) and the audiobooks ([TAB_BOOKS]).
 */
const val TAB_HOME = "home"

/** The room the floating bar takes over the bottom of a page. */
internal val BOTTOM_NAV_SPACE = 88.dp

/**
 * The room the floating bars take over the bottom of a page, for what scrolls under them to clear
 * it: the one of the pages and, while something is in its queue, the one of the music above it.
 */
internal val BOTTOM_BAR_SPACE: Dp
    @Composable get() = BOTTOM_NAV_SPACE + if (MusicPlayer.now.collectAsState().value.queued) MUSIC_BAR_SPACE else 0.dp

private class Tab(val key: String, val label: Int, val icon: ImageVector, val selectedIcon: ImageVector)

private val TABS = listOf(
    Tab(TAB_HOME, R.string.nav_home, Icons.Outlined.Home, Icons.Filled.Home),
    Tab(TAB_MUSIC, R.string.s_music, Icons.Outlined.LibraryMusic, Icons.Filled.LibraryMusic),
    Tab(TAB_BOOKS, R.string.music_books, Icons.AutoMirrored.Outlined.MenuBook, Icons.AutoMirrored.Filled.MenuBook),
)

/** Where a tab sits in the bar, for the pages to slide in from its side. */
internal fun tabIndex(key: String) = TABS.indexOfFirst { it.key == key }

/**
 * The floating bar at the bottom of the app: a bar of near black with a golden line, where the
 * chosen tab grows to show its name on gold and the others keep only their icon.
 */
@Composable
internal fun FloatingBottomBar(current: String, visible: Boolean, onSelect: (String) -> Unit, modifier: Modifier = Modifier) {
    AnimatedVisibility(
        visible = visible,
        modifier = modifier,
        enter = slideInVertically(spring(dampingRatio = 0.75f, stiffness = Spring.StiffnessMediumLow)) { it * 2 } + fadeIn(),
        exit = slideOutVertically(spring(stiffness = Spring.StiffnessMedium)) { it * 2 } + fadeOut(),
    ) {
        Surface(
            shape = RoundedCornerShape(28.dp),
            color = DF.Nav,
            border = androidx.compose.foundation.BorderStroke(1.dp, DF.Line),
        ) {
            Row(Modifier.padding(6.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                for (tab in TABS) TabPill(tab, tab.key == current) { onSelect(tab.key) }
            }
        }
    }
}

@Composable
private fun TabPill(tab: Tab, selected: Boolean, onClick: () -> Unit) {
    // The gold under the chosen tab.
    val gold by animateFloatAsState(if (selected) 1f else 0f, androidx.compose.animation.core.tween(320, easing = DfMotion.Reveal), label = "tab gold")
    val content by animateColorAsState(if (selected) DF.OnPrimary else DF.Muted, label = "tab content")
    val shape = RoundedCornerShape(22.dp)
    // The icon of the tab just chosen gives a lively bounce.
    val scale by animateFloatAsState(if (selected) 1f else 0.86f, spring(dampingRatio = 0.42f, stiffness = 380f), label = "tab icon")
    Row(
        Modifier
            .height(56.dp)
            .dueffePress(0.92f)
            .clip(shape)
            .drawBehind { if (gold > 0f) drawRect(DF.Gold, alpha = gold) }
            .selectable(selected = selected, interactionSource = null, indication = null, role = Role.Tab, onClick = onClick)
            .padding(horizontal = 18.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            if (selected) tab.selectedIcon else tab.icon,
            contentDescription = if (selected) null else str(tab.label),
            tint = content,
            modifier = Modifier.size(24.dp).graphicsLayer { scaleX = scale; scaleY = scale },
        )
        AnimatedVisibility(
            visible = selected,
            enter = expandHorizontally(spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessMediumLow)) + fadeIn(),
            exit = shrinkHorizontally(spring(stiffness = Spring.StiffnessMedium)) + fadeOut(),
        ) {
            Text(
                str(tab.label),
                style = MaterialTheme.typography.labelLarge,
                color = content,
                maxLines = 1,
                modifier = Modifier.padding(start = 10.dp),
            )
        }
    }
}
