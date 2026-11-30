package app.hommaterial.data

import android.content.Context
import androidx.annotation.StringRes
import app.hommaterial.App
import app.hommaterial.R
import app.hommaterial.str
import java.io.IOException
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject

/** What the id of an LG TV starts with, telling it apart from the remotes of SwitchBot. */
const val LG_PREFIX = "lg:"

/**
 * An LG TV with webOS, paired on the home network. [key] is what the TV gave when the request was
 * accepted on its screen; [pin] the fingerprint of its certificate as first seen, so that another
 * machine answering at the same address is not taken for it; [macs] wake it up from standby.
 * [apps] are the apps it has and [inputs] its sources, such as the HDMI ports, by id, as last asked.
 */
data class LgTv(
    val id: String,
    val name: String,
    val host: String,
    val key: String,
    val pin: String,
    val macs: List<String> = emptyList(),
    val apps: Map<String, String> = emptyMap(),
    val inputs: Map<String, String> = emptyMap(),
) {
    /** The TV among the remotes, next to those of SwitchBot. */
    fun asRemote() = Remote(id, name, LG_TYPE)

    fun toJson(): JSONObject = JSONObject()
        .put("id", id).put("name", name).put("host", host).put("key", key).put("pin", pin)
        .put("macs", JSONArray(macs))
        .put("apps", JSONObject(apps))
        .put("inputs", JSONObject(inputs))

    companion object {
        fun fromJson(o: JSONObject) = LgTv(
            o.getString("id"),
            o.getString("name"),
            o.getString("host"),
            o.getString("key"),
            o.getString("pin"),
            o.optJSONArray("macs")?.let { a -> (0 until a.length()).map(a::getString) }.orEmpty(),
            o.optJSONObject("apps")?.let { a -> a.keys().asSequence().associateWith(a::getString) }.orEmpty(),
            o.optJSONObject("inputs")?.let { a -> a.keys().asSequence().associateWith(a::getString) }.orEmpty(),
        )
    }
}

/** A TV that answered the search on the network, not paired yet; [name] is the one the user gave it, when it tells. */
data class FoundTv(val host: String, val name: String?)

/** A failure of a TV, told with one of the app's texts. */
class LgTvException(@StringRes val text: Int, private vararg val args: Any) : Exception() {
    override val message: String get() = str(text, *args)
}

/**
 * The LG TVs, through the home server: it finds them on its network, pairs them, keeps their keys
 * and presses their keys. Without a server there are none.
 */
class LgTvClient {
    private fun server() {
        if (!ServerSync.active) throw IOException(str(R.string.server_off_now))
    }

    /** Asks the home server to look for TVs on its network. */
    suspend fun discover(): List<FoundTv> {
        server()
        val found = ServerSync.call("POST", "/api/lg/discover", JSONObject()).optJSONArray("found") ?: JSONArray()
        return found.mapObjects { o -> FoundTv(o.getString("host"), o.optString("name").takeIf { it.isNotBlank() && it != "null" }) }
    }

    /**
     * Pairs the TV at [host] through the home server, which keeps the key; the TV asks the user on
     * screen, while [onAsking] is called.
     */
    suspend fun pair(host: String, onAsking: () -> Unit = {}): LgTv {
        server()
        ServerSync.call("POST", "/api/lg/pair", JSONObject().put("host", host))
        while (true) {
            delay(1_000)
            val pairing = try {
                ServerSync.call("GET", "/api/lg/pair")
            } catch (e: IOException) {
                continue
            }
            if (pairing.optBoolean("asking")) onAsking()
            pairing.optString("error").takeIf { it.isNotBlank() && it != "null" }?.let { throw Exception(it) }
            if (pairing.optBoolean("done")) {
                ServerSync.pull()
                return LgTvs(App.instance).all().find { it.host == host } ?: throw LgTvException(R.string.lgtv_unreachable, host)
            }
        }
    }

    /** Carries out a [command] of the app on [tv], on the server. */
    suspend fun send(tv: LgTv, command: String, parameter: String = "default") {
        server()
        ServerSync.call("POST", "/api/remotes/send", JSONObject().put("id", tv.id).put("command", command).put("parameter", parameter))
    }

    /** The apps of [tv], by id, read anew by the server. */
    suspend fun apps(tv: LgTv): Map<String, String> {
        server()
        ServerSync.call("POST", "/api/lg/${ServerSync.encode(tv.id)}/apps", JSONObject())
        ServerSync.pull()
        return LgTvs(App.instance).all().find { it.id == tv.id }?.apps.orEmpty()
    }

    /** The sources of [tv], by id, such as the HDMI ports: the server reads them with the apps. */
    fun inputs(tv: LgTv): Map<String, String> = LgTvs(App.instance).all().find { it.id == tv.id }?.inputs.orEmpty()

    /** Turns the text [sent] in the field open on [tv] into [typed]. */
    suspend fun type(tv: LgTv, sent: String, typed: String) {
        server()
        ServerSync.call("POST", "/api/lg/${ServerSync.encode(tv.id)}/type", JSONObject().put("sent", sent).put("typed", typed))
    }

    /** Presses Enter on the keyboard of [tv], as at the end of a search. */
    suspend fun enter(tv: LgTv) {
        server()
        ServerSync.call("POST", "/api/lg/${ServerSync.encode(tv.id)}/enter", JSONObject())
    }
}

/** The TVs paired on the home server, as the server last gave them; none without a server. */
class LgTvs(context: Context) {
    private val prefs = context.getSharedPreferences("lgtv", Context.MODE_PRIVATE)

    fun all(): List<LgTv> = if (!ServerSync.active) emptyList() else runCatching {
        JSONArray(prefs.getString("tvs", "[]")).mapObjects(LgTv::fromJson)
    }.getOrDefault(emptyList())

    /** Keeps [tv], in its place when known, else in the place of one paired before at the same address. */
    fun put(tv: LgTv): List<LgTv> {
        val all = all()
        // On the home server a new name is given there; a TV paired through it is there already.
        all.find { it.id == tv.id }?.takeIf { ServerSync.active && it.name != tv.name }?.let {
            ServerSync.send("POST", "/api/lg/${ServerSync.encode(tv.id)}/rename", JSONObject().put("name", tv.name))
        }
        if (all.any { it.id == tv.id }) return save(all.map { if (it.id == tv.id) tv else it })
        return save(all.filter { it.host != tv.host } + tv)
    }

    fun remove(id: String): List<LgTv> {
        if (ServerSync.active) ServerSync.send("DELETE", "/api/lg/${ServerSync.encode(id)}")
        return save(all().filter { it.id != id })
    }

    /** Keeps only [tvs], as those of a backup. */
    fun replaceAll(tvs: List<LgTv>): List<LgTv> = save(tvs.distinctBy { it.id })

    private fun save(tvs: List<LgTv>): List<LgTv> {
        prefs.edit().putString("tvs", JSONArray(tvs.map { it.toJson() }).toString()).apply()
        return tvs
    }
}
