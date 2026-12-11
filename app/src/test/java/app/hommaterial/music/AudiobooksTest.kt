package app.hommaterial.music

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AudiobooksTest {
    private fun track(folder: String, title: String, number: Int = 0) =
        Track("uri:$folder/$title", title, "", "", "", folder, 0, number, 0, 0)

    @Test
    fun theFolderOfTheAudiobooksHoldsTheBooks() {
        assertTrue(Audiobooks.isBook(track("Audiolibri/Dune", "01")))
        assertTrue(Audiobooks.isBook(track("audiobooks", "Alone")))
        assertFalse(Audiobooks.isBook(track("Rock/Audiolibri", "Song")))
        assertFalse(Audiobooks.isBook(track("", "Song")))
    }

    @Test
    fun eachFolderIsABookWithItsChaptersInOrder() {
        val tracks = listOf(
            track("Audiolibri/Dune/CD2", "b", 1),
            track("Audiolibri/Dune/CD1", "a", 2),
            track("Audiolibri/Dune/CD1", "c", 1),
            track("Audiolibri/Emma", "x"),
            track("Audiolibri", "Alone"),
        )
        assertEquals("Audiolibri/Dune", Audiobooks.key(tracks[0]))
        assertEquals("Dune", Audiobooks.title(tracks[0]))
        assertEquals(listOf("c", "a", "b"), Audiobooks.chapters(tracks, "Audiolibri/Dune").map { it.title })
        // A file alone in the folder of the audiobooks is a book by itself.
        assertEquals(tracks[4].uri, Audiobooks.key(tracks[4]))
        assertEquals("Alone", Audiobooks.title(tracks[4]))
    }
}
