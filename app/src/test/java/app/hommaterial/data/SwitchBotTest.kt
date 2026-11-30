package app.hommaterial.data

import org.junit.Assert.assertEquals
import org.junit.Test

class SwitchBotTest {
    @Test
    fun remotesLearntByHandAreToldApart() {
        assertEquals(RemoteKind.TV, Remote("1", "Sala", "TV").kind)
        assertEquals(RemoteKind.TV, Remote("1", "Sala", "DIY TV").kind)
        assertEquals(RemoteKind.AIR_CONDITIONER, Remote("2", "Clima", "DIY Air Conditioner").kind)
        assertEquals(RemoteKind.CUSTOM, Remote("3", "Luci", "Others").kind)
        assertEquals(RemoteKind.OTHER, Remote("4", "Ventilatore", "Fan").kind)
    }
}
