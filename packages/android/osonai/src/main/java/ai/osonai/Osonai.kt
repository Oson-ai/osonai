package ai.osonai

import android.content.Context
import android.util.Log
import java.lang.ref.WeakReference
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import org.json.JSONArray
import org.json.JSONObject

/** The chat colors. [primary] is a CSS color, for example "#0F766E". */
data class OsonaiTheme(val primary: String? = null, val mode: Mode = Mode.SYSTEM) {
    enum class Mode { LIGHT, DARK, SYSTEM }
}

/** The chat settings. [manifestJson] is the text of the app's harness manifest.json. */
data class OsonaiConfig(
    val runtimeUrl: String,
    val appKey: String,
    val manifestJson: String,
    val title: String? = null,
    val greeting: String? = null,
    val suggestions: List<String> = emptyList(),
    val placeholder: String? = null,
    /** Replaces built-in texts of the chat screen by key, for example mapOf("notNow" to "Hozir emas") (docs/mobile.md). */
    val strings: Map<String, String> = emptyMap(),
    val theme: OsonaiTheme? = null,
    val showClose: Boolean = false,
    val debug: Boolean = false,
    /** Where the user id the Osonai server issued is kept. Null: SharedPreferences ([PrefsUserIdStore]). */
    val userIdStore: UserIdStore? = null,
    /** The model may answer with views (HTML it writes) that the chat shows and the user can tap (docs/mobile.md). */
    val views: Boolean = false,
    /** The text of the app's harness/design.json: the colors, font and style of the chat and those views. */
    val designJson: String? = null,
    /** Origins those views may load pictures from, for example listOf("https://cdn.example.com"). Nothing else loads. */
    val imageOrigins: List<String> = emptyList(),
)

/**
 * Keeps the user id the Osonai server issued to this install (docs/mobile.md, "User identity"). The id works
 * like a password: keep it out of logs. Called on the main thread; keep it quick.
 */
interface UserIdStore {
    fun load(): String?
    fun save(id: String)
}

/** The default store: SharedPreferences "ai.osonai.sdk", key "user_id". Android backup restores it if the app allows backup. */
class PrefsUserIdStore(context: Context) : UserIdStore {
    private val prefs = context.applicationContext.getSharedPreferences("ai.osonai.sdk", Context.MODE_PRIVATE)
    override fun load(): String? = prefs.getString("user_id", null)
    override fun save(id: String) {
        prefs.edit().putString("user_id", id).apply()
    }
}

/**
 * An app function for one tool. It gets the arguments the Harness validated, resolved and bound
 * (app-function names, for example productId) and returns any JSON value: JSONObject, JSONArray,
 * Map, List, String, number, Boolean or null. A throw answers the model with the message.
 * It runs on the main thread: switch to Dispatchers.IO for blocking work.
 */
typealias OsonaiTool = suspend (args: JSONObject) -> Any?

/**
 * One chat: the config, the app's tool functions, the screen context and the callbacks.
 * Show it with [OsonaiChatView]. Use it from the main thread. Call [release] when the chat ends for good.
 */
class Osonai(val config: OsonaiConfig) {
    private val manifest = JSONObject(config.manifestJson) // a bad manifest fails here, not in the WebView
    private val design = config.designJson?.let { JSONObject(it) } // a bad design file fails here too
    internal val instanceId = OsonaiRegistry.register(this)
    internal val tools = linkedMapOf<String, OsonaiTool>()
    private val outbox = mutableListOf<JSONObject>()
    internal var sessionId = ""
    private var mergingContext = false
    internal var presentedActivity = WeakReference<OsonaiChatActivity>(null)
    internal var launchingActivity = false

    /** Tool functions run here, also while the view is off screen. Only [release] cancels it. */
    internal val scope = MainScope()

    /** True after [release]: tools answer ok false, and [ask], [open] and [reset] are ignored. */
    internal var released = false
        private set

    // Weak: the app owns the view. An Osonai that outlives the Activity does not keep it.
    private var viewRef = WeakReference<OsonaiChatView>(null)
    internal var view: OsonaiChatView?
        get() = viewRef.get()
        set(v) {
            viewRef = WeakReference(v)
        }

    /** After each turn: the reply text and the names of the tools that ran. Refresh your screens here. */
    var onTurnEnd: ((text: String, tools: List<String>) -> Unit)? = null

    /** The user tapped Close (shown when [OsonaiConfig.showClose] or when presented by the SDK). */
    var onClose: (() -> Unit)? = null

    /** Optional override for presenting the chat screen when [ask] or [open] is called. */
    var onOpenChat: (() -> Unit)? = null

    /**
     * The user tapped a card in the chat that names a host app screen (manifest view `open`), for example
     * kind "product" and the product id. Open that screen here.
     */
    var onOpen: ((kind: String, id: String) -> Unit)? = null

    /** The chat could not connect to the Osonai server, or a turn failed. */
    var onError: ((message: String) -> Unit)? = null

    /** What is on screen now, for example current_screen and current_product_id. An open chat gets it at once. */
    var context: Map<String, Any?> = emptyMap()
        set(value) {
            field = value
            if (!mergingContext) {
                view?.takeIf { it.ready }?.evaluate(message("context").put("context", JSONObject(value)))
            }
        }

    /** Registers the app function for tool [name]. Register every tool before the chat view loads. */
    fun tool(name: String, handler: OsonaiTool) {
        tools[name] = handler
    }

    /** Opens the chat and sends [prompt], as if typed. */
    @JvmOverloads
    fun ask(prompt: String, context: Map<String, Any?>? = null, newChat: Boolean = false) =
        runOpen(prompt, context, newChat)

    /** Opens the chat without sending a message. */
    @JvmOverloads
    fun open(context: Map<String, Any?>? = null, newChat: Boolean = false) =
        runOpen("", context, newChat)

    /** Dismisses the chat when presented by the SDK. */
    fun close() = dismissPresented()

    /** Starts a new conversation. */
    fun reset() {
        if (released) {
            Log.w(TAG, "reset() after release() is ignored.")
            return
        }
        sessionId = ""
        outbox.clear()
        view?.takeIf { it.ready }?.evaluate(message("reset"))
    }

    /**
     * Ends this chat: cancels the tool functions that still run and destroys the chat view's WebView.
     * Call it once, for example in the Activity's onDestroy. Do not use this Osonai after it: a tool_call
     * answers ok false, and ask, open and reset are ignored. Other chat views of this Osonai stay: destroy them.
     */
    fun release() {
        released = true
        OsonaiRegistry.remove(instanceId)
        dismissPresented()
        scope.cancel()
        view?.destroy()
        view = null
        outbox.clear()
    }

    private fun runOpen(prompt: String, extra: Map<String, Any?>?, newChat: Boolean) {
        if (released) {
            Log.w(TAG, "ask()/open() after release() is ignored.")
            return
        }
        var added: Map<String, Any?>? = null
        if (extra != null) {
            mergingContext = true
            context = context + extra
            mergingContext = false
            added = extra
        }
        val text = prompt.trim()
        if (newChat) sessionId = ""
        val opener = onOpenChat
        if (opener != null) {
            opener.invoke()
        } else {
            presentBuiltInIfNeeded()
        }
        val v = view
        if (v != null && v.ready) {
            if (text.isNotEmpty() || newChat) {
                val m = message("ask")
                if (text.isNotEmpty()) m.put("text", text)
                if (added != null) m.put("context", JSONObject(added))
                if (newChat) m.put("newChat", true)
                v.evaluate(m)
            } else if (added != null) {
                v.evaluate(message("context").put("context", JSONObject(context)))
            }
        } else {
            if (text.isNotEmpty() || newChat) outbox.clear()
            if (text.isNotEmpty()) {
                val m = message("ask").put("text", text)
                if (newChat) m.put("newChat", true)
                outbox += m
            }
        }
    }

    private fun presentBuiltInIfNeeded() {
        val existing = presentedActivity.get()
        if (existing != null && !existing.isFinishing && !existing.isDestroyed) return
        if (launchingActivity) return
        if (view?.isAttachedToWindow == true) return
        val act = OsonaiInitProvider.currentActivity.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
        val ctx = act ?: OsonaiInitProvider.appContext ?: run {
            Log.w(TAG, "Could not present OsonaiChatActivity: application context is unavailable.")
            return
        }
        launchingActivity = true
        OsonaiChatActivity.launch(ctx, instanceId, newTask = act == null)
    }

    internal fun dismissPresented() {
        launchingActivity = false
        val act = presentedActivity.get() ?: return
        presentedActivity = WeakReference(null)
        if (!act.isFinishing && !act.isDestroyed) act.finish()
    }

    /** The store for the user id: the config's, else SharedPreferences (needs a context, so made by the view). */
    internal fun userIdStore(context: Context): UserIdStore = config.userIdStore ?: PrefsUserIdStore(context)

    internal fun initMessage(userId: String?, bridgeKey: String, sdkPresented: Boolean = false): JSONObject = message("init").put(
        "config",
        JSONObject()
            .put("runtimeUrl", config.runtimeUrl)
            .put("appKey", config.appKey)
            .put("manifest", manifest)
            .put("tools", JSONArray(tools.keys))
            .put("context", JSONObject(context))
            .put("title", config.title)
            .put("greeting", config.greeting)
            .put("suggestions", JSONArray(config.suggestions))
            .put("placeholder", config.placeholder)
            .put("strings", JSONObject(config.strings))
            .put("theme", config.theme?.let { JSONObject().put("primary", it.primary).put("mode", it.mode.name.lowercase()) })
            .put("showClose", config.showClose || sdkPresented)
            .put("debug", config.debug)
            .put("userId", userId) // a null value leaves the key out
            .put("sessionId", sessionId.takeIf { it.isNotEmpty() })
            .put("skipSuggestions", true.takeIf { outbox.any { m -> m.optString("type") == "ask" && m.optString("text").isNotEmpty() } })
            .put("views", config.views)
            .put("design", design)
            .put("imageOrigins", JSONArray(config.imageOrigins))
            .put("bridgeKey", bridgeKey)
            .put("sdk", BuildConfig.SDK)
            .put("abilities", JSONArray(listOf("open_link"))),
    )

    /** Called by the view after init: what the app sent before the page was ready. */
    internal fun flush(v: OsonaiChatView) {
        outbox.forEach(v::evaluate)
        outbox.clear()
    }
}

internal const val TAG = "Osonai"

internal fun message(type: String): JSONObject = JSONObject().put("v", 1).put("type", type)
