package app.hommaterial.music

import androidx.media3.common.C
import androidx.media3.exoplayer.source.ShuffleOrder
import kotlin.random.Random

/**
 * The order of the songs in shuffle. A new queue is mixed at random; a song put in the middle of
 * the queue plays right after the one before it, so "play next" stays next also in shuffle; songs
 * added at the end play after all the others.
 */
class NextShuffleOrder(private val shuffled: IntArray, private val random: Random = Random.Default) : ShuffleOrder {
    private val positions = IntArray(shuffled.size).also { p -> shuffled.forEachIndexed { pos, i -> p[i] = pos } }

    override fun getLength() = shuffled.size

    override fun getNextIndex(index: Int) = positions[index].let { if (it + 1 < shuffled.size) shuffled[it + 1] else C.INDEX_UNSET }

    override fun getPreviousIndex(index: Int) = positions[index].let { if (it > 0) shuffled[it - 1] else C.INDEX_UNSET }

    override fun getLastIndex() = if (shuffled.isEmpty()) C.INDEX_UNSET else shuffled.last()

    override fun getFirstIndex() = if (shuffled.isEmpty()) C.INDEX_UNSET else shuffled.first()

    override fun cloneAndInsert(insertionIndex: Int, insertionCount: Int): ShuffleOrder {
        val order = shuffled.map { if (it >= insertionIndex) it + insertionCount else it }.toMutableList()
        val added = (insertionIndex until insertionIndex + insertionCount).toList()
        when {
            order.isEmpty() -> order += added.shuffled(random)
            insertionIndex >= shuffled.size -> order += added
            insertionIndex == 0 -> order.addAll(0, added)
            else -> order.addAll(order.indexOf(insertionIndex - 1) + 1, added)
        }
        return NextShuffleOrder(order.toIntArray(), random)
    }

    override fun cloneAndRemove(indexFrom: Int, indexToExclusive: Int): ShuffleOrder {
        val count = indexToExclusive - indexFrom
        val order = shuffled.filter { it < indexFrom || it >= indexToExclusive }.map { if (it >= indexToExclusive) it - count else it }
        return NextShuffleOrder(order.toIntArray(), random)
    }

    override fun cloneAndClear(): ShuffleOrder = NextShuffleOrder(IntArray(0), random)
}
