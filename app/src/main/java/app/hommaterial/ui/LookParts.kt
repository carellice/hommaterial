package app.hommaterial.ui

import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/*
 * More pieces of the screens: the slider, the tabs over a page and the entries of the side bar,
 * each the Material component it stands for, in the colors of Dueffe.
 */

@Composable
internal fun AppSlider(
    value: Float,
    onValueChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    valueRange: ClosedFloatingPointRange<Float> = 0f..1f,
    steps: Int = 0,
    onValueChangeFinished: (() -> Unit)? = null,
) = Slider(value, onValueChange, modifier, enabled, valueRange, steps, onValueChangeFinished)

/** The tabs over a page; more than fit across a phone scroll sideways. */
@Composable
internal fun AppTabRow(titles: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    val tabs = @Composable {
        titles.forEachIndexed { i, title ->
            Tab(selected = i == selected, onClick = { onSelect(i) }, text = { Text(title, maxLines = 1) })
        }
    }
    if (titles.size > 5) PrimaryScrollableTabRow(selectedTabIndex = selected, modifier = modifier, edgePadding = 0.dp) { tabs() }
    else PrimaryTabRow(selectedTabIndex = selected, modifier = modifier) { tabs() }
}

/** An entry of the wide side bar. */
@Composable
internal fun AppNavItem(label: String, icon: ImageVector, selected: Boolean, onClick: () -> Unit) = NavigationDrawerItem(
    label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
    icon = { Icon(icon, contentDescription = null) },
    selected = selected,
    onClick = onClick,
)

/** An entry of the narrow side bar. */
@Composable
internal fun AppRailItem(label: String, icon: ImageVector, selected: Boolean, onClick: () -> Unit) = NavigationRailItem(
    selected = selected,
    onClick = onClick,
    icon = { Icon(icon, contentDescription = null) },
    label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
)
