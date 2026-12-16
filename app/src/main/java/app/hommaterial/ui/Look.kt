package app.hommaterial.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Dp

/*
 * The pieces every screen is built from, in the Dueffe look ([Dueffe.kt]): the app has no other.
 */

/** Behind a whole screen: the living aurora of Dueffe. */
@Composable
internal fun ScreenSurface(modifier: Modifier = Modifier, content: @Composable () -> Unit) =
    Surface(modifier.fillMaxSize().screenTexture(), color = Color.Transparent, contentColor = MaterialTheme.colorScheme.onBackground, content = content)

/** The background a Scaffold paints: none, the aurora of [screenTexture] lies under it. */
internal fun screenColor(): Color = Color.Transparent

@Composable
internal fun Modifier.screenTexture(): Modifier = dueffeAurora()

/** A tile of the home, on or off; [clicks] holds what a touch does and [modifier] gives the size. */
@Composable
internal fun TileSurface(on: Boolean, modifier: Modifier, clicks: Modifier, content: @Composable () -> Unit) =
    DueffeTile(on, modifier, clicks, content)

/** The bar on top of a screen. */
@Composable
internal fun AppTopBar(
    title: @Composable () -> Unit,
    navigationIcon: @Composable () -> Unit = {},
    actions: @Composable RowScope.() -> Unit = {},
) = DueffeTopBar(title, navigationIcon, actions)

/** The on/off switch. */
@Composable
internal fun AppSwitch(checked: Boolean, onCheckedChange: ((Boolean) -> Unit)?, modifier: Modifier = Modifier, enabled: Boolean = true) =
    DueffeSwitch(checked, onCheckedChange, modifier, enabled)

/** A chip to choose among a few values. */
@Composable
internal fun AppFilterChip(
    selected: Boolean,
    onClick: () -> Unit,
    label: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    leadingIcon: (@Composable () -> Unit)? = null,
) = DueffeFilterChip(selected, onClick, label, modifier, leadingIcon)

/** The button of a secondary action. */
@Composable
internal fun AppTonalButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = ButtonDefaults.ContentPadding,
    content: @Composable RowScope.() -> Unit,
) = DueffeTonalButton(onClick, modifier, enabled, contentPadding, content)

/** The button of a dialog. */
@Composable
internal fun AppTextButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable RowScope.() -> Unit,
) = TextButton(onClick = onClick, modifier = modifier, enabled = enabled, content = content)

/** The button of the main action. */
@Composable
internal fun AppButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = ButtonDefaults.ContentPadding,
    content: @Composable RowScope.() -> Unit,
) = DueffeButton(onClick, modifier, enabled, contentPadding, content)

/** The rounded corners of a card or a key. */
internal fun corners(radius: Dp): Shape = RoundedCornerShape(radius)

/** A round shape: a pill, a badge, a tick. */
internal fun pill(): Shape = CircleShape
