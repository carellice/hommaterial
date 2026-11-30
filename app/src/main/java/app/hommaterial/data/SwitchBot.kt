package app.hommaterial.data

import android.content.Context
import app.hommaterial.R
import app.hommaterial.str
import java.io.IOException
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject

/** What a remote can do, which decides the buttons the app gives it. */
enum class RemoteKind { TV, AIR_CONDITIONER, CUSTOM, OTHER }

/** The type of the paired LG TVs among the remotes. */
const val LG_TYPE = "LG webOS"

/**
 * An infrared remote set up on a SwitchBot hub, [type] being the name SwitchBot gives its kind;
 * or an LG TV, driven on the network instead, as [lg] tells.
 */
data class Remote(val id: String, val name: String, val type: String) {
    val lg: Boolean get() = id.startsWith(LG_PREFIX)

    val kind: RemoteKind
        // The remotes learnt button by button are named as the ready-made ones, after "DIY".
        get() = when (type.removePrefix("DIY ").lowercase()) {
            "tv", "iptv", "streamer", "set top box", "lg webos" -> RemoteKind.TV
            "air conditioner" -> RemoteKind.AIR_CONDITIONER
            "others" -> RemoteKind.CUSTOM
            else -> RemoteKind.OTHER
        }

    fun toJson(): JSONObject = JSONObject().put("id", id).put("name", name).put("type", type)

    companion object {
        fun fromJson(o: JSONObject) = Remote(o.getString("id"), o.getString("name"), o.getString("type"))
    }
}

/**
 * What an air conditioner was last told. Infrared goes one way: the app cannot ask the appliance,
 * and every command must carry all of this at once. [mode] and [fan] are the numbers SwitchBot uses.
 */
data class AcSetting(val temperature: Int = 24, val mode: Int = 2, val fan: Int = 1) {
    fun toJson(): JSONObject = JSONObject().put("temperature", temperature).put("mode", mode).put("fan", fan)

    companion object {
        fun fromJson(o: JSONObject) = AcSetting(o.optInt("temperature", 24), o.optInt("mode", 2), o.optInt("fan", 1))
    }
}

/**
 * SwitchBot, through the home server: the keys and the calls to the official API stay there.
 * Without a server there are no remotes. What is kept here is what the server last gave.
 */
class SwitchBot(context: Context, @Suppress("UNUSED_PARAMETER") http: OkHttpClient) {
    private val prefs = context.getSharedPreferences("switchbot", Context.MODE_PRIVATE)

    val connected: Boolean get() = ServerSync.active && ServerSync.switchBotLinked

    private fun server() {
        if (!ServerSync.active) throw IOException(str(R.string.server_off_now))
    }

    /** Gives the keys to the home server, which asks SwitchBot from there. */
    suspend fun link(token: String, secret: String): List<Remote> {
        server()
        ServerSync.call("POST", "/api/switchbot/connect", JSONObject().put("token", token).put("secret", secret))
        ServerSync.pull()
        return remotes()
    }

    /** The same, without waiting, as a backup restores the keys. */
    fun connect(token: String, secret: String) {
        if (ServerSync.active) ServerSync.send("POST", "/api/switchbot/connect", JSONObject().put("token", token).put("secret", secret))
    }

    fun disconnect() {
        if (ServerSync.active) ServerSync.send("POST", "/api/switchbot/disconnect")
    }

    /** The token and the secret, for the backup; null while not linked. */
    fun keys(): Pair<String, String>? =
        prefs.getString("token", null)?.let { it to prefs.getString("secret", "").orEmpty() }

    /** The remotes as the server last gave them. */
    fun remotes(): List<Remote> = if (!ServerSync.active) emptyList() else runCatching {
        JSONArray(prefs.getString("remotes", "[]")).mapObjects(Remote::fromJson)
    }.getOrDefault(emptyList())

    suspend fun fetchRemotes(): List<Remote> {
        if (!ServerSync.active) return emptyList()
        ServerSync.call("POST", "/api/switchbot/remotes", JSONObject())
        ServerSync.pull()
        return remotes()
    }

    /** Presses a button: one of those SwitchBot knows for the kind of remote, or a [custom] one by its name. */
    suspend fun send(remote: Remote, command: String, parameter: String = "default", custom: Boolean = false) {
        server()
        ServerSync.call(
            "POST",
            "/api/remotes/send",
            JSONObject().put("id", remote.id).put("command", command).put("parameter", parameter).put("custom", custom),
        )
    }

    /**
     * The names of the buttons the user added to each remote, by remote. SwitchBot does not list
     * the buttons learnt by hand, so they are typed in the app as they are named there.
     */
    fun buttons(): Map<String, List<String>> = runCatching {
        val json = JSONObject(prefs.getString("buttons", "{}")!!)
        json.keys().asSequence().associateWith { id ->
            json.getJSONArray(id).let { a -> (0 until a.length()).map(a::getString) }
        }
    }.getOrDefault(emptyMap())

    fun putButtons(buttons: Map<String, List<String>>) {
        val json = JSONObject()
        for ((id, names) in buttons) json.put(id, JSONArray(names))
        prefs.edit().putString("buttons", json.toString()).apply()
    }

    /** The ids of the remotes the user does not want in the list. */
    fun hidden(): Set<String> = prefs.getStringSet("hidden", emptySet())!!.toSet()

    fun putHidden(hidden: Set<String>) = prefs.edit().putStringSet("hidden", hidden).apply()

    fun acSettings(): Map<String, AcSetting> = runCatching {
        val json = JSONObject(prefs.getString("ac", "{}")!!)
        json.keys().asSequence().associateWith { AcSetting.fromJson(json.getJSONObject(it)) }
    }.getOrDefault(emptyMap())

    fun putAcSetting(id: String, setting: AcSetting) {
        val json = JSONObject()
        for ((key, value) in acSettings() + (id to setting)) json.put(key, value.toJson())
        prefs.edit().putString("ac", json.toString()).apply()
    }
}
