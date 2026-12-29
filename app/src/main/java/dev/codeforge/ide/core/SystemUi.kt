package dev.codeforge.ide.core

import android.annotation.TargetApi
import android.app.Activity
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher

/**
 * Edge-to-edge layout and predictive back, shared by the editor and the preview window.
 *
 * Apps that target Android 15 and newer always draw behind the status bar, the navigation bar and the keyboard:
 * `statusBarColor` and `adjustResize` no longer do anything there. [edgeToEdge] pads the root view by those areas instead,
 * so the web UI keeps the exact size of the visible area (and still "shrinks" when the keyboard opens).
 */
object SystemUi {
    /** [root] must be the activity's content view; its background shows behind the system bars. */
    fun edgeToEdge(activity: Activity, root: View) {
        if (Build.VERSION.SDK_INT < 30) return     // Android 8 to 10 still resize the window themselves
        @Suppress("DEPRECATION")
        activity.window.setDecorFitsSystemWindows(false)
        activity.window.isNavigationBarContrastEnforced = false
        root.setOnApplyWindowInsetsListener { v, insets ->
            val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsets.CONSUMED
        }
        root.requestApplyInsets()
    }

    /**
     * Back handling for Android 13+, where `onBackPressed()` is not called for apps that target Android 16.
     * While [enabled] is false the system handles Back itself, including the predictive "back to home" animation.
     */
    class BackHandler(private val activity: Activity, private val onBack: () -> Unit) {
        private var registered: Any? = null

        var enabled: Boolean = false
            set(value) {
                if (field == value) return
                field = value
                if (Build.VERSION.SDK_INT >= 33) { if (value) register() else unregister() }
            }

        @TargetApi(33)
        private fun register() {
            val cb = OnBackInvokedCallback { onBack() }
            activity.onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb)
            registered = cb
        }

        @TargetApi(33)
        private fun unregister() {
            (registered as? OnBackInvokedCallback)?.let { activity.onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
            registered = null
        }
    }
}
