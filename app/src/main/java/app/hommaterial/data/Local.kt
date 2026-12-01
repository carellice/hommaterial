package app.hommaterial.data

import android.content.Context
import android.content.SharedPreferences
import app.hommaterial.quick.Alerts
import app.hommaterial.quick.PowerTile
import app.hommaterial.quick.Quick
import app.hommaterial.quick.Schedules
import app.hommaterial.quick.Timers
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject

/** One client for the whole process, so that the app and what runs outside it share the connections. */
class Clients private constructor() {
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()
    val api = HomeApi()
    // Shared as well: a connection kept open for the keys serves the app and the shortcuts alike.
    val lgTv = LgTvClient()

    companion object {
        @Volatile
        private var instance: Clients? = null

        @Suppress("UNUSED_PARAMETER")
        fun get(context: Context): Clients = instance ?: synchronized(this) {
            instance ?: Clients().also { instance = it }
        }
    }
}

/**
 * Once, after the update that left Alexa: its sign-in goes and, without a home server, so do its
 * devices and what acts on them (rooms, groups, timers, schedules, automations, history). With a
 * server the server does the same, and the phone takes what it has.
 */
fun forgetAlexa(context: Context) {
    val settings = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
    if (settings.getBoolean("alexaGone", false)) return
    val auth = context.getSharedPreferences("auth", Context.MODE_PRIVATE)
    if (!ServerSync.active && (auth.contains("refreshToken") || Cache(context).devices().isNotEmpty())) {
        Timers.cancelAll(context)
        Schedules.cancelAll(context)
        Cache(context).prefs.edit().clear().apply()
        Alerts.schedule(context)
        History(context).clear()
        Quick.refresh(context)
    }
    auth.edit().clear().apply()
    settings.edit().putBoolean("alexaGone", true).remove("askAlexa").remove("voiceEcho").apply()
}

/** What is remembered on the phone about the account: devices, last known states, choices. */
class Cache(context: Context) {
    val prefs: SharedPreferences = context.getSharedPreferences("cache", Context.MODE_PRIVATE)

    fun devices(): List<Device> = runCatching {
        JSONArray(prefs.getString("devices", "[]")).mapObjects(Device::fromJson)
    }.getOrDefault(emptyList())

    fun states(): Map<String, DeviceState> = runCatching {
        val json = JSONObject(prefs.getString("states", "{}")!!)
        json.keys().asSequence().associateWith { DeviceState.fromJson(json.getJSONObject(it)) }
    }.getOrDefault(emptyMap())

    fun hidden(): Set<String> = prefs.getStringSet("hidden", emptySet())!!.toSet()

    fun favorites(): Set<String> = prefs.getStringSet("favorites", emptySet())!!.toSet()

    /**
     * The room the user moved each device to, by applianceId: a name, or an empty text for no room.
     * Devices that are not here stay in the room their service gives them.
     */
    fun rooms(): Map<String, String> = runCatching {
        val json = JSONObject(prefs.getString("rooms", "{}")!!)
        json.keys().asSequence().associateWith { json.getString(it) }
    }.getOrDefault(emptyMap())

    fun putRooms(rooms: Map<String, String>) = prefs.edit().putString("rooms", JSONObject(rooms).toString()).apply()

    /** The rooms the user created, which exist even while no device is in them. */
    fun roomList(): List<String> = strings("roomList")

    fun putRoomList(rooms: List<String>) = prefs.edit().putString("roomList", JSONArray(rooms).toString()).apply()

    /** The other names of each room, by its name: what it may be called by voice. */
    fun roomAliases(): Map<String, List<String>> = runCatching { readAliases(JSONObject(prefs.getString("roomAliases", "{}")!!)) }
        .getOrDefault(emptyMap())

    fun putRoomAliases(aliases: Map<String, List<String>>) =
        prefs.edit().putString("roomAliases", aliasesJson(aliases).toString()).apply()

    fun groups(): List<Group> = runCatching {
        JSONArray(prefs.getString("groups", "[]")).mapObjects(Group::fromJson)
    }.getOrDefault(emptyList())

    fun putGroups(groups: List<Group>) =
        prefs.edit().putString("groups", JSONArray(groups.map { it.toJson() }).toString()).apply()

    /** The order the user gave the tiles of each section of the home, by section: their ids. */
    fun order(): Map<String, List<String>> = runCatching {
        val json = JSONObject(prefs.getString("order", "{}")!!)
        json.keys().asSequence().associateWith { section ->
            json.getJSONArray(section).let { a -> (0 until a.length()).map(a::getString) }
        }
    }.getOrDefault(emptyMap())

    fun tileSpans(): Map<String, Int> = runCatching {
        app.hommaterial.data.tileSpans(JSONObject(prefs.getString("tileSpans", "{}")!!))
    }.getOrDefault(emptyMap())

    fun putTileSpans(spans: Map<String, Int>) = prefs.edit().putString("tileSpans", JSONObject(spans).toString()).apply()

    fun putOrder(order: Map<String, List<String>>) {
        val json = JSONObject()
        for ((section, ids) in order) json.put(section, JSONArray(ids))
        prefs.edit().putString("order", json.toString()).apply()
    }

    fun macros(): List<Macro> = runCatching {
        JSONArray(prefs.getString("macros", "[]")).mapObjects(Macro::fromJson)
    }.getOrDefault(emptyList())

    fun putMacros(macros: List<Macro>) =
        prefs.edit().putString("macros", JSONArray(macros.map { it.toJson() }).toString()).apply()

    /**
     * What is listed under the app icon, in order: "device:" or "group:" followed by an id. Null
     * until the user chooses, and the favorites are listed instead.
     */
    fun shortcuts(): List<String>? = if (prefs.contains("shortcuts")) strings("shortcuts") else null

    fun putShortcuts(shortcuts: List<String>?) {
        val editor = prefs.edit()
        if (shortcuts == null) {
            editor.remove("shortcuts")
        } else {
            editor.putString("shortcuts", JSONArray(shortcuts).toString())
        }
        editor.apply()
    }

    fun widget(): WidgetConfig = runCatching {
        WidgetConfig.fromJson(JSONObject(prefs.getString("widget", "{}")!!))
    }.getOrDefault(WidgetConfig())

    fun putWidget(config: WidgetConfig) = prefs.edit().putString("widget", config.toJson().toString()).apply()

    private fun strings(key: String): List<String> = runCatching {
        val json = JSONArray(prefs.getString(key, "[]"))
        (0 until json.length()).map { json.getString(it) }
    }.getOrDefault(emptyList())

    /** applianceId of the device driven by each quick settings tile, null for the free ones. */
    fun tileDevices(): List<String?> = List(PowerTile.SLOTS) { prefs.getString("tileDevice$it", null) }

    fun putTileDevice(slot: Int, applianceId: String?) =
        prefs.edit().putString("tileDevice$slot", applianceId).apply()

    fun putStates(states: Map<String, DeviceState>) {
        val json = JSONObject().also { json -> states.forEach { (id, st) -> json.put(id, st.toJson()) } }
        prefs.edit().putString("states", json.toString()).apply()
    }
}

/** The other names of the rooms as kept and backed up: an object of arrays, by the name of the room. */
fun aliasesJson(aliases: Map<String, List<String>>): JSONObject =
    JSONObject().apply { aliases.filterValues { it.isNotEmpty() }.forEach { (room, names) -> put(room, JSONArray(names)) } }

fun readAliases(json: JSONObject): Map<String, List<String>> = json.keys().asSequence().associateWith { room ->
    json.optJSONArray(room)?.let { a -> (0 until a.length()).map { a.optString(it).trim() }.filter { it.isNotEmpty() } }.orEmpty()
}.filterValues { it.isNotEmpty() }
