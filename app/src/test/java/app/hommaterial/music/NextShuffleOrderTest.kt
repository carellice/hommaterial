package app.hommaterial.music

import androidx.media3.common.C
import androidx.media3.exoplayer.source.ShuffleOrder
import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.random.Random

class NextShuffleOrderTest {
    private fun ShuffleOrder.list(): List<Int> {
        val out = mutableListOf<Int>()
        var i = firstIndex
        while (i != C.INDEX_UNSET) {
            out += i
            i = getNextIndex(i)
        }
        return out
    }

    @Test
    fun newQueueIsMixed() {
        val order = NextShuffleOrder(IntArray(0), Random(1)).cloneAndInsert(0, 5)
        assertEquals((0 until 5).toList(), order.list().sorted())
    }

    @Test
    fun playNextGoesRightAfterTheCurrentSong() {
        // Plays 2, then 0, 3, 1; a song added after index 2 (at 3) plays next.
        val order = NextShuffleOrder(intArrayOf(2, 0, 3, 1)).cloneAndInsert(3, 1)
        assertEquals(listOf(2, 3, 0, 4, 1), order.list())
    }

    @Test
    fun addToQueueGoesLast() {
        val order = NextShuffleOrder(intArrayOf(2, 0, 1)).cloneAndInsert(3, 2)
        assertEquals(listOf(2, 0, 1, 3, 4), order.list())
    }

    @Test
    fun removeKeepsTheOrder() {
        val order = NextShuffleOrder(intArrayOf(2, 0, 3, 1)).cloneAndRemove(1, 2)
        assertEquals(listOf(1, 0, 2), order.list())
    }
}
