package ai.osonai

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.Window
import android.widget.FrameLayout
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

internal object OsonaiRegistry {
    private val seq = AtomicInteger(0)
    private val instances = ConcurrentHashMap<Int, WeakReference<Osonai>>()

    fun register(osonai: Osonai): Int {
        val id = seq.incrementAndGet()
        instances[id] = WeakReference(osonai)
        return id
    }

    fun get(id: Int): Osonai? = instances[id]?.get()

    fun remove(id: Int) {
        instances.remove(id)
    }
}

internal class OsonaiChatActivity : Activity() {
    private var osonai: Osonai? = null
    private var chatView: OsonaiChatView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        requestWindowFeature(Window.FEATURE_NO_TITLE)
        super.onCreate(savedInstanceState)
        val instance = OsonaiRegistry.get(intent.getIntExtra(EXTRA_ID, 0))
        if (instance == null || instance.released) {
            finish()
            return
        }
        osonai = instance
        instance.launchingActivity = false
        instance.presentedActivity = WeakReference(this)

        val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val dark = when (instance.config.theme?.mode) {
            OsonaiTheme.Mode.DARK -> true
            OsonaiTheme.Mode.LIGHT -> false
            else -> night
        }
        val bg = Color.parseColor(if (dark) "#121315" else "#ffffff")
        window.decorView.setBackgroundColor(bg)

        val view = OsonaiChatView(this, instance, sdkPresented = true)
        chatView = view
        setContentView(FrameLayout(this).apply {
            setBackgroundColor(bg)
            fitsSystemWindows = true
            addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        })
    }

    override fun onDestroy() {
        chatView?.destroy()
        chatView = null
        osonai?.let {
            if (it.presentedActivity.get() === this) it.presentedActivity = WeakReference(null)
            it.launchingActivity = false
        }
        osonai = null
        super.onDestroy()
    }

    internal companion object {
        private const val EXTRA_ID = "ai.osonai.INSTANCE_ID"

        fun launch(context: Context, instanceId: Int, newTask: Boolean) {
            val intent = Intent(context, OsonaiChatActivity::class.java).putExtra(EXTRA_ID, instanceId)
            if (newTask) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }
    }
}
