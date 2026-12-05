package app.hommaterial.ui

import android.annotation.SuppressLint
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import app.hommaterial.AlexaAttempt
import app.hommaterial.HomeViewModel
import app.hommaterial.R
import app.hommaterial.UiState
import app.hommaterial.str
import kotlinx.coroutines.launch

// Linking Alexa on the home server, optional: the sign-in happens on the page of Amazon in a
// WebView, whose final address goes to the server; it keeps only the key it gives (web/js/ui/services.js).

/** The national Amazon sites an Alexa account can belong to, as pwa/server/src/alexa.ts knows them. */
private val MARKETPLACES = listOf("amazon.it", "amazon.de", "amazon.fr", "amazon.es", "amazon.co.uk", "amazon.com")

/** Amazon always signs the Alexa app in on amazon.com, whatever the account's marketplace. */
private const val LOGIN_DOMAIN = "amazon.com"

@Composable
internal fun AlexaSettings(state: UiState, vm: HomeViewModel) {
    var linking by remember { mutableStateOf(false) }
    var unlinking by remember { mutableStateOf(false) }
    val marketplace = state.alexa
    if (marketplace != null) {
        Setting(title = str(R.string.alexa_linked), text = marketplace)
        Setting(title = str(R.string.alexa_unlink), onClick = { unlinking = true })
    } else {
        Setting(title = str(R.string.alexa_connect), text = str(R.string.alexa_connect_text), onClick = { linking = true })
    }
    if (linking) AlexaDialog(vm) { linking = false }
    if (unlinking) {
        ConfirmDialog(
            title = str(R.string.alexa_unlink),
            text = str(R.string.alexa_unlink_text),
            confirm = str(R.string.alexa_unlink),
            onConfirm = vm::disconnectAlexa,
            onDismiss = { unlinking = false },
        )
    }
}

/** First the Amazon site, then its sign-in page; the final address it reaches is caught and sent to the server. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AlexaDialog(vm: HomeViewModel, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var marketplace by remember { mutableStateOf(MARKETPLACES.first()) }
    var attempt by remember { mutableStateOf<AlexaAttempt?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val current = attempt
    if (current != null) {
        AmazonSignIn(current, onCancel = { attempt = null }) { landing ->
            attempt = null
            busy = true
            scope.launch {
                error = vm.connectAlexa(landing)
                busy = false
                if (error == null) onDismiss()
            }
        }
        return
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(str(R.string.alexa_connect)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(str(R.string.alexa_how), style = MaterialTheme.typography.bodySmall)
                Text(str(R.string.alexa_marketplace), style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (domain in MARKETPLACES) {
                        AppFilterChip(selected = marketplace == domain, onClick = { marketplace = domain }, label = { Text(domain) })
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true
                error = null
                scope.launch {
                    val (found, failure) = vm.alexaAttempt(marketplace)
                    attempt = found
                    error = failure
                    busy = false
                }
            }) { Text(str(R.string.alexa_open)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(str(R.string.cancel)) } },
    )
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun AmazonSignIn(attempt: AlexaAttempt, onCancel: () -> Unit, onLanding: (String) -> Unit) {
    Dialog(onDismissRequest = onCancel, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        ScreenSurface {
            Column {
                AppTopBar(
                    title = { Text(str(R.string.alexa_connect)) },
                    navigationIcon = {
                        IconButton(onClick = onCancel) { Icon(Icons.Outlined.Close, contentDescription = str(R.string.cancel)) }
                    },
                )
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { context ->
                        val site = "https://www.$LOGIN_DOMAIN"
                        val cookies = CookieManager.getInstance()
                        cookies.removeAllCookies(null)
                        cookies.setAcceptCookie(true)
                        for ((name, value) in listOf("frc" to attempt.frc, "map-md" to attempt.mapMd)) {
                            cookies.setCookie(site, "$name=$value; Domain=.$LOGIN_DOMAIN; Path=/; Secure")
                        }
                        WebView(context).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            webViewClient = object : WebViewClient() {
                                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                                    // Amazon lands here once the sign-in, any 2-step check included, is done.
                                    if (request.url.path != "/ap/maplanding") return false
                                    onLanding(request.url.toString())
                                    return true
                                }
                            }
                            loadUrl(attempt.url)
                        }
                    },
                    onRelease = { it.destroy() },
                )
            }
        }
    }
}
