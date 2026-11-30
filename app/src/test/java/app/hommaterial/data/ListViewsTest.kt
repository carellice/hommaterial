package app.hommaterial.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ListViewsTest {
    private val todo = TodoList("a1", "", ListViews.TO_DO, 0)
    private val shopping = TodoList("a2", "", ListViews.SHOPPING, 0)
    private val notion = TodoList("notion:page:1", "Spesa", LIST_NOTION, null)

    @Test
    fun `the lists for what is to do and to buy are those chosen, else those of their type`() {
        val lists = listOf(todo, shopping, notion)
        assertEquals(todo, ListViews().defaultOf(lists, ListViews.TO_DO))
        assertEquals(notion, ListViews(shopping = notion.id).defaultOf(lists, ListViews.SHOPPING))
        // A list chosen and gone: none.
        assertNull(ListViews(shopping = "gone").defaultOf(listOf(notion), ListViews.SHOPPING))
    }

    @Test
    fun `the choices travel in the json`() {
        val views = ListViews(todo = notion.id)
        assertEquals(views, ListViews.fromJson(views.toJson()))
        assertNull(ListViews.fromJson(JSONObject("""{"todo":null}""")).todo)
    }
}
