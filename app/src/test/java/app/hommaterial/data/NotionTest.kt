package app.hommaterial.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotionTest {
    @Test
    fun `a list of Notion is told from those of Alexa by its id`() {
        val source = NotionSource("1a2b-3c", NotionSource.KIND_DATABASE, "Spesa")
        assertEquals(source.copy(name = ""), NotionSource.ofList(source.listId))
        assertNull(NotionSource.ofList("amzn1.list.TO_DO"))
    }

    @Test
    fun `a database is done by its checkbox, or by a status in the complete group`() {
        val checkbox = NotionSchema.of(
            JSONObject("""{"properties":{"Nome":{"type":"title"},"Fatto":{"type":"checkbox"}}}"""),
        )
        assertEquals("Nome", checkbox.title)
        assertTrue(checkbox.done(JSONObject("""{"Fatto":{"checkbox":true}}""")))
        assertEquals("""{"Fatto":{"checkbox":false}}""", checkbox.change(false).toString())

        val status = NotionSchema.of(
            JSONObject(
                """{"properties":{"Name":{"type":"title"},"Stato":{"type":"status","status":{
                "options":[{"id":"a","name":"Da fare"},{"id":"b","name":"In corso"},{"id":"c","name":"Fatto"}],
                "groups":[{"name":"To-do","option_ids":["a"]},{"name":"In progress","option_ids":["b"]},{"name":"Complete","option_ids":["c"]}]}}}}""",
            ),
        )
        assertTrue(status.done(JSONObject("""{"Stato":{"status":{"name":"Fatto"}}}""")))
        assertFalse(status.done(JSONObject("""{"Stato":{"status":{"name":"In corso"}}}""")))
        assertEquals("Fatto", status.change(true)!!.getJSONObject("Stato").getJSONObject("status").getString("name"))
        assertEquals("Da fare", status.change(false)!!.getJSONObject("Stato").getJSONObject("status").getString("name"))
        assertNull(NotionSchema.of(JSONObject("""{"properties":{"Name":{"type":"title"}}}""")).change(true))
    }

    @Test
    fun `the blocks of a note keep their text and their kind`() {
        val todo = JSONObject("""{"id":"b1","type":"to_do","to_do":{"checked":true,"rich_text":[{"plain_text":"Latte"}]}}""")
        val block = noteBlock(todo, 1)
        assertEquals(NoteBlock("todo", "Latte", checked = true, depth = 1, id = "b1", type = "to_do"), block)
        assertTrue(block!!.editable)
        assertFalse(noteBlock(JSONObject("""{"id":"b2","type":"divider","divider":{}}"""), 0)!!.editable)
        // A note kept from before the ids has nothing to change.
        assertFalse(NoteBlock("p", "Vecchia").editable)
        assertNull(noteBlock(JSONObject("""{"type":"image","image":{}}"""), 0))
    }

    @Test
    fun `the suggested phrases leave out those already taken`() {
        val answer = JSONObject("""{"short":["Buonanotte","“Film”."," "],"medium":["Accendi la luce del film"],"long":[]}""")
        val found = parsePhrases(answer, listOf("buonanotte"))
        assertEquals(listOf("Film"), found.short)
        assertEquals(listOf("Accendi la luce del film"), found.medium)
        assertTrue(found.long.isEmpty())
    }
}
