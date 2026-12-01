package app.hommaterial.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Thermostat
import androidx.compose.material.icons.outlined.Timer
import androidx.compose.material.icons.outlined.WaterDrop
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.hommaterial.HomeViewModel
import app.hommaterial.R
import app.hommaterial.VoiceReply
import app.hommaterial.data.CalendarEvent
import app.hommaterial.data.Device
import app.hommaterial.data.SHOW_KINDS
import app.hommaterial.quick.Quick
import app.hommaterial.quick.clock
import app.hommaterial.str
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.delay

/*
 * What an answer of the assistant is about, in cards under its words: the weather, the agenda of
 * today and tomorrow, the things of the home (a touch switches them), the temperatures, the timers.
 * The brief shows them all. Read live from the state, but the events, which come with the reply.
 * The web app shows the brief alike: BriefCards in ui/brief.js.
 */

@Composable
internal fun BriefCards(reply: VoiceReply, vm: HomeViewModel) = ReplyCards(null, reply.events, vm)

/** One thing of the home in a card: [onClick] switches or runs it, when it can be; [toggle] when it is a switch. */
private data class Chip(
    val icon: ImageVector,
    val name: String,
    val status: String,
    val lit: Boolean,
    val toggle: Boolean,
    val onClick: (() -> Unit)?,
)

/**
 * The cards of [show] (SHOW_KINDS and keys of the home), or everything when null, as in the brief.
 * [events] is the agenda, null without a calendar.
 */
@Composable
internal fun ReplyCards(show: List<String>?, events: List<CalendarEvent>?, vm: HomeViewModel, modifier: Modifier = Modifier) {
    val state by vm.state.collectAsState()
    val all = show == null
    val asked = show.orEmpty()
    fun wants(kind: String) = all || kind in asked
    val devices = state.devices.filter { it.applianceId !in state.hidden }
    fun deviceChip(d: Device): Chip {
        val st = state.states[d.applianceId]
        val reachable = st?.reachable != false
        val lit = reachable && st?.power == true
        val status = if (!reachable) str(R.string.brief_unreachable) else str(if (lit) R.string.on else R.string.off)
        return Chip(iconFor(d), d.name, status, lit, toggle = true) { vm.setPower(d, !lit) }
    }
    // The things asked about, each once: a group stands for its devices.
    val keys = asked.filter { it !in SHOW_KINDS }.flatMap { key ->
        state.groups.find { "group:${it.id}" == key }?.devices ?: listOf(key)
    }.distinct()
    val chips = if (all) {
        devices.filter { it.hasPower }.map(::deviceChip).sortedByDescending { it.lit }
    } else {
        keys.mapNotNull { key ->
            devices.find { it.applianceId == key }?.takeIf { it.hasPower }?.let(::deviceChip)
                ?: state.macros.find { Quick.macroKey(it.id) == key }?.let { m ->
                    val busy = m.id in state.busy
                    Chip(Icons.Outlined.AutoAwesome, m.name, str(if (busy) R.string.brief_running else R.string.brief_custom), busy, toggle = false) {
                        vm.runMacro(m)
                    }
                }
                ?: state.shownRemotes.find { Quick.remoteKey(it.id) == key }?.let { r ->
                    Chip(iconFor(r), r.name, str(R.string.brief_remote), lit = true, toggle = false, onClick = null)
                }
        }
    }
    val climate = devices.filter { all || "climate" in asked || it.applianceId in keys }
        .mapNotNull { d -> state.states[d.applianceId]?.takeIf { it.temperature?.isNaN() == false }?.let { d to it } }
    val timers = if (!wants("timers")) emptyList() else {
        state.timers.map { (id, at) -> Triple(Icons.Outlined.Timer, state.devices.find { it.applianceId == id }?.name ?: id, at) } +
            state.schedules.filter { it.enabled }.map { Triple(Icons.Outlined.Schedule, it.label, it.at) }
    }
    var index = 0
    Column(modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (wants("weather") && state.weather != null) Appear(index++) { WeatherHomeCard(state, vm) }
        if (wants("agenda") && events != null) Appear(index++) { AgendaCard(events) }
        if (chips.isNotEmpty()) Appear(index++) {
            val on = chips.count { it.lit }
            BriefSection(
                Icons.Outlined.Home, str(R.string.brief_home), Color(0xFFF5A623),
                if (!all) null else if (on == 0) str(R.string.brief_all_off) else str(R.string.brief_on_count, on, chips.size),
            ) {
                // Alone, a thing takes the whole width.
                if (chips.size == 1) {
                    DeviceChip(chips.single(), Modifier.fillMaxWidth(), large = true)
                } else {
                    chips.chunked(2).forEach { row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            row.forEach { DeviceChip(it, Modifier.weight(1f)) }
                            if (row.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
        }
        if (climate.isNotEmpty()) Appear(index++) {
            BriefSection(Icons.Outlined.Thermostat, str(R.string.brief_climate), Color(0xFFE5534B)) {
                climate.forEach { (d, s) -> ClimateRow(d.name, s.temperature!!, s.humidity) }
            }
        }
        if (timers.isNotEmpty()) Appear(index++) {
            BriefSection(Icons.Outlined.Timer, str(R.string.brief_timers), Color(0xFF8E7CF0)) {
                timers.sortedBy { it.third }.forEach { (icon, label, at) -> TimerRow(icon, label, clock(at)) }
            }
        }
    }
}

/** Comes in from below, one card after the other. */
@Composable
private fun Appear(index: Int, content: @Composable () -> Unit) {
    val appear = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        delay(150L + index * 110L)
        appear.animateTo(1f, tween(450, easing = FastOutSlowInEasing))
    }
    Box(Modifier.graphicsLayer { alpha = appear.value; translationY = (1 - appear.value) * 24.dp.toPx() }) { content() }
}

/** A card of the brief: a round badge of its color, the title, a word on the right, then what it holds. */
@Composable
private fun BriefSection(icon: ImageVector, title: String, accent: Color, trailing: String? = null, content: @Composable () -> Unit) {
    Surface(shape = corners(24.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(36.dp).clip(CircleShape).background(accent.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
                    Icon(icon, null, tint = accent, modifier = Modifier.size(20.dp))
                }
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 12.dp).weight(1f))
                if (trailing != null) Text(trailing, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            content()
        }
    }
}

/** The events of today and tomorrow as a page of a diary: the hours on the left, a colored line, the title. */
@Composable
private fun AgendaCard(events: List<CalendarEvent>) {
    val zone = ZoneId.systemDefault()
    val today = LocalDate.now(zone)
    fun dayOf(e: CalendarEvent) = maxOf(Instant.ofEpochMilli(e.start).atZone(zone).toLocalDate(), today)
    val days = listOf(today, today.plusDays(1)).associateWith { day -> events.filter { dayOf(it) == day }.sortedWith(compareBy({ !it.allDay }, { it.start })) }
    val total = days.values.sumOf { it.size }
    BriefSection(Icons.Outlined.CalendarMonth, str(R.string.brief_agenda), Color(0xFF4FA3F7), total.takeIf { it > 0 }?.toString()) {
        if (total == 0) {
            Text(str(R.string.brief_no_events), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            return@BriefSection
        }
        val dateFormat = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)
        days.forEach { (day, list) ->
            if (list.isEmpty()) return@forEach
            val first = day == today
            val accent = if (first) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.tertiary
            Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.Bottom) {
                Text(str(if (first) R.string.calendar_today else R.string.calendar_tomorrow), style = MaterialTheme.typography.labelLarge, color = accent, fontWeight = FontWeight.Bold)
                Text(day.format(dateFormat), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 8.dp))
            }
            list.forEach { e ->
                Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(corners(14.dp)).background(accent.copy(alpha = 0.07f)), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.width(72.dp).padding(start = 12.dp), verticalArrangement = Arrangement.Center) {
                        if (e.allDay) {
                            Text(str(R.string.calendar_all_day), style = MaterialTheme.typography.labelSmall, color = accent, fontWeight = FontWeight.SemiBold)
                        } else {
                            Text(clock(e.start), style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.Bold)
                            Text(clock(e.end), style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"), modifier = Modifier.alpha(0.6f))
                        }
                    }
                    Box(Modifier.padding(vertical = 8.dp).width(4.dp).height(32.dp).clip(CircleShape).background(accent))
                    Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp).weight(1f)) {
                        Text(e.title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        if (e.location.isNotBlank()) {
                            Text(e.location, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

/** A thing of the home: lit in the colors of the app when on, faint when off; a touch switches or runs it. */
@Composable
private fun DeviceChip(chip: Chip, modifier: Modifier, large: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    val lit = chip.lit
    Row(
        modifier
            .clip(corners(if (large) 20.dp else 16.dp))
            .background(if (lit) colors.primaryContainer else colors.surfaceContainerHighest.copy(alpha = 0.6f))
            .then(if (chip.onClick != null) Modifier.clickable(onClick = chip.onClick) else Modifier)
            .padding(if (large) 14.dp else 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(if (large) 48.dp else 32.dp).clip(CircleShape).background(if (lit) colors.primary else colors.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            Icon(chip.icon, null, tint = if (lit) colors.onPrimary else colors.onSurfaceVariant, modifier = Modifier.size(if (large) 26.dp else 18.dp))
        }
        Column(Modifier.padding(start = if (large) 14.dp else 10.dp).weight(1f)) {
            Text(
                chip.name, style = if (large) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelLarge,
                maxLines = 1, overflow = TextOverflow.Ellipsis, color = if (lit) colors.onPrimaryContainer else colors.onSurface,
            )
            Text(
                chip.status, style = if (large) MaterialTheme.typography.labelLarge else MaterialTheme.typography.labelSmall,
                color = if (lit) colors.onPrimaryContainer else colors.onSurfaceVariant, modifier = Modifier.alpha(0.8f),
            )
        }
        // Alone and switchable: a switch says it can be touched.
        if (large && chip.toggle && chip.onClick != null) AppSwitch(checked = lit, onCheckedChange = { chip.onClick.invoke() })
    }
}

/** The color of a temperature of a room: cold blue, mild green, warm orange, hot red. */
private fun warmth(t: Double) = when {
    t < 17 -> Color(0xFF4FA3F7)
    t < 24 -> Color(0xFF43B581)
    t < 27 -> Color(0xFFF5A623)
    else -> Color(0xFFE5534B)
}

@Composable
private fun ClimateRow(name: String, temperature: Double, humidity: Int?) {
    val tint = warmth(temperature)
    Row(Modifier.fillMaxWidth().clip(corners(14.dp)).background(tint.copy(alpha = 0.08f)).padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.Thermostat, null, tint = tint, modifier = Modifier.size(22.dp))
        Text(name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 10.dp).weight(1f))
        if (humidity != null) {
            Icon(Icons.Outlined.WaterDrop, null, tint = Color(0xFF4FA3F7), modifier = Modifier.size(16.dp))
            Text("$humidity%", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(start = 2.dp, end = 12.dp))
        }
        Text("%.1f°".format(temperature), style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum"), color = tint, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun TimerRow(icon: ImageVector, label: String, time: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = Color(0xFF8E7CF0), modifier = Modifier.size(20.dp))
        Text(label, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 12.dp).weight(1f))
        Surface(shape = CircleShape, color = Color(0xFF8E7CF0).copy(alpha = 0.16f)) {
            Text(time, style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
        }
    }
}
