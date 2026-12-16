package app.hommaterial.data

import app.hommaterial.App
import app.hommaterial.R
import app.hommaterial.str
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

/**
 * The smart home devices, all through the home server: it speaks to the services the account
 * linked (SwitchBot and the others) and the phone only asks it. Without a server there are none.
 */
class HomeApi {
    /** The devices of the linked services, read anew by the server. */
    suspend fun devices(): List<Device> {
        if (!ServerSync.active) return emptyList()
        ServerSync.call("POST", "/api/devices/refresh", JSONObject())
        ServerSync.pull()
        return Cache(App.instance).devices()
    }

    /** Current state of every given device, keyed by applianceId. */
    suspend fun states(devices: List<Device>): Map<String, DeviceState> {
        if (devices.isEmpty() || !ServerSync.active) return emptyMap()
        val answer = ServerSync.call("POST", "/api/devices/states", JSONObject().put("ids", JSONArray(devices.map { it.applianceId })))
        val states = answer.optJSONObject("states") ?: JSONObject()
        return states.keys().asSequence().associateWith { DeviceState.fromJson(states.getJSONObject(it)) }
    }

    suspend fun setPower(device: Device, on: Boolean) = control(device, JSONObject().put("action", "power").put("on", on))

    suspend fun setBrightness(device: Device, percent: Int) =
        control(device, JSONObject().put("action", "brightness").put("brightness", percent))

    /** [colorName] is one of the names of [ColorChoice], such as "red" or "sky_blue"; [white] for a shade of white. */
    suspend fun setColor(device: Device, colorName: String, white: Boolean) =
        control(device, JSONObject().put("action", "color").put("color", colorName).put("white", white))

    private suspend fun control(device: Device, body: JSONObject) {
        if (!ServerSync.active) throw IOException(str(R.string.server_off_now))
        ServerSync.call("POST", "/api/devices/control", body.put("applianceId", device.applianceId))
    }
}

