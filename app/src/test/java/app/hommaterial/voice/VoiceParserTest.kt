package app.hommaterial.voice

import app.hommaterial.data.Device
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceParserTest {
    private fun device(id: String, name: String, room: String?, hasPower: Boolean = true) =
        Device(id, "e$id", name, "LIGHT", room, hasPower, hasBrightness = false, isSensor = !hasPower)

    private val devices = listOf(
        device("1", "Luce cucina", "Cucina"),
        device("2", "Presa forno", "Cucina"),
        device("3", "Stufa", "Salotto"),
        device("4", "Lampada", "Salotto"),
        device("5", "Termometro", "Salotto", hasPower = false),
        device("6", "Stufa bagno", "Bagno"),
        device("7", "Luce", "Studio"),
    )

    private fun run(vararg heard: String) = parseVoice(heard.toList(), devices)

    private fun ran(result: VoiceResult) = (result as VoiceResult.Run).command

    private fun asked(result: VoiceResult) = (result as VoiceResult.Ask).options

    @Test
    fun questionsAboutWhatIsOnAreToldApartFromCommands() {
        val home = listOf(
            device("a", "Plafoniera", "Camera di Flavio"),
            device("b", "Monitor", "Camera di Flavio"),
            device("d", "Plafoniera", "Salotto"),
        )
        val one = parseStatus(listOf("la plafoniera in camera di Flavio è accesa?"), home)!!
        assertEquals(Triple(true, listOf("a"), 'a'), Triple(one.single, one.devices.map { it.applianceId }, one.ending))
        val room = parseStatus(listOf("quali dispositivi sono accesi in camera di Flavio?"), home)!!
        assertEquals(Triple(false, "Camera di Flavio", 2), Triple(room.single, room.room, room.devices.size))
        val all = parseStatus(listOf("quali dispositivi sono accesi in casa?"), home)!!
        assertEquals(null to 3, all.room to all.devices.size)
        assertEquals(3, parseStatus(listOf("what is on?"), home)!!.devices.size)
        assertEquals("b", parseStatus(listOf("is the monitor on?"), home)!!.devices.single().applianceId)
        assertEquals(null, parseStatus(listOf("la plafoniera è accesa?"), home))
        assertEquals(null, parseStatus(listOf("accendi la plafoniera in salotto"), home))
        assertEquals(null, parseStatus(listOf("spegni la luce accesa"), home))
    }

    @Test
    fun exactNameRunsAtOnce() {
        val command = ran(run("accendi la lampada"))
        assertEquals("Lampada", command.devices.single().name)
        assertTrue(command.on)
    }

    @Test
    fun switchesOff() {
        val command = ran(run("Spegni la presa del forno, per favore"))
        assertEquals("Presa forno", command.devices.single().name)
        assertEquals(false, command.on)
    }

    @Test
    fun accentsAndPluralsDoNotMatter() {
        assertEquals("Luce cucina", ran(run("Accèndi le luci della cucina")).devices.single().name)
    }

    @Test
    fun shorterNameWinsWhenSaidAlone() {
        assertEquals("Stufa", ran(run("spegni la stufa")).devices.single().name)
    }

    @Test
    fun roomTellsApartDevicesWithTheSameName() {
        assertEquals("Luce", ran(run("accendi la luce in studio")).devices.single().name)
    }

    @Test
    fun otherNamesOfARoomCount() {
        val aliases = mapOf("Studio" to listOf("camera Flavio"))
        // The other name tells the device apart as the name of the room would…
        assertEquals("Luce", ran(parseVoice(listOf("accendi la luce in camera Flavio"), devices, aliases)).devices.single().name)
        // …and stands for the whole room.
        val options = asked(parseVoice(listOf("spegni tutto in camera Flavio"), devices, aliases))
        assertEquals("Studio", options.first().room)
    }

    @Test
    fun severalDevicesAtOnce() {
        val home = listOf(
            device("a", "Plafoniera", "Camera di Flavio"),
            device("b", "Monitor", "Camera di Flavio"),
            device("c", "Portatile lavoro", "Camera di Flavio"),
            device("d", "Plafoniera", "Salotto"),
        )
        val on = ran(parseVoice(listOf("accendi portatile lavoro e plafoniera in camera di Flavio"), home))
        assertEquals(listOf("c", "a"), on.devices.map { it.applianceId })
        assertTrue(on.on)
        val off = ran(parseVoice(listOf("spegni plafoniera, monitor e portatile lavoro in camera di Flavio"), home))
        assertEquals(listOf("a", "b", "c"), off.devices.map { it.applianceId })
        assertEquals(false, off.on)
        // Each device takes the last verb said before it.
        val home2 = home + device("e", "Stufa elettrica", "Camera di Flavio")
        val mixed = parseVoice(listOf("accendi plafoniera e spegni stufa elettrica in camera di Flavio"), home2) as VoiceResult.Run
        assertEquals(listOf("a"), mixed.command.devices.map { it.applianceId })
        assertTrue(mixed.command.on)
        assertEquals(listOf("e"), mixed.more.single().devices.map { it.applianceId })
        assertEquals(false, mixed.more.single().on)
        // Without the room the plafoniera is not told apart: asked as usual.
        assertTrue(parseVoice(listOf("spegni plafoniera e monitor"), home) is VoiceResult.Ask)
    }

    @Test
    fun partialNameAsks() {
        val options = asked(run("accendi il forno"))
        assertEquals("Presa forno", options.first().devices.single().name)
    }

    @Test
    fun wholeRoomAlwaysAsks() {
        val options = asked(run("spegni tutto in salotto"))
        assertEquals("Salotto", options.first().room)
        assertEquals(listOf("Stufa", "Lampada"), options.first().devices.map { it.name })
    }

    @Test
    fun sensorsAreNeverSwitched() {
        assertTrue(run("accendi il termometro") is VoiceResult.Unknown)
    }

    @Test
    fun noVerbIsNotACommand() {
        assertTrue(run("la lampada") is VoiceResult.Unknown)
    }

    @Test
    fun unknownDeviceIsNotACommand() {
        assertTrue(run("accendi la lavatrice") is VoiceResult.Unknown)
    }

    @Test
    fun betterGuessOfTheRecognizerWins() {
        assertEquals("Lampada", ran(run("accendi la rampa", "accendi la lampada")).devices.single().name)
    }

    @Test
    fun customDevicesAndRemotesAreUnderstoodByTheirWholeName() {
        val macros = listOf("m1" to "Postazione", "m2" to "Buonanotte casa")
        val remotes = listOf("r1" to "TV Salotto")
        assertEquals(ExtraCommand.Run("m1"), parseExtras(listOf("esegui la postazione"), macros, remotes))
        val guesses = listOf("avvia buonanotte", "avvia buonanotte casa")
        assertEquals(ExtraCommand.Run("m2"), parseExtras(guesses, macros, remotes))
        assertEquals(ExtraCommand.Remote("r1", false), parseExtras(listOf("Spegni la TV del salotto"), macros, remotes))
        assertEquals(ExtraCommand.Remote("r1", true), parseExtras(listOf("turn on the tv salotto"), macros, remotes))
        // A custom device is never "switched off", and half a name is not enough.
        assertEquals(null, parseExtras(listOf("spegni postazione"), macros, remotes))
        assertEquals(null, parseExtras(listOf("accendi la tv"), macros, remotes))
        val groups = listOf("g1" to "Gruppo sera")
        assertEquals(ExtraCommand.Group("g1", true), parseExtras(listOf("accendi gruppo sera"), macros, remotes, groups))
        assertEquals(ExtraCommand.Group("g1", false), parseExtras(listOf("spegni il gruppo sera"), macros, remotes, groups))
        assertEquals(null, parseExtras(listOf("esegui gruppo sera"), macros, remotes, groups))
    }

    @Test
    fun voicePhrasesAreUnderstoodWholeAndAlone() {
        val phrases = listOf("m1" to listOf("Buonanotte", "vado a letto"), "m2" to listOf("Esco di casa"))
        assertEquals("m1", parsePhrase(listOf("buonanotte!"), phrases))
        assertEquals("m1", parsePhrase(listOf("Alexa, vado a letto"), phrases))
        assertEquals("m2", parsePhrase(listOf("esco casa", "esco di casa"), phrases))
        // A longer sentence is a command of its own, and goes on to Alexa.
        assertEquals(null, parsePhrase(listOf("buonanotte a tutti quanti"), phrases))
        assertEquals(null, parsePhrase(listOf(""), phrases))
    }

    @Test
    fun englishIsUnderstoodToo() {
        val command = ran(run("turn off the Lampada, please"))
        assertEquals("Lampada", command.devices.single().name)
        assertEquals(false, command.on)
        assertEquals("Salotto", asked(run("turn on everything in the Salotto")).first().room)
    }
}
