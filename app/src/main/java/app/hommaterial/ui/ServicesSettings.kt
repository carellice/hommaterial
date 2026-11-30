package app.hommaterial.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import app.hommaterial.HomeViewModel
import app.hommaterial.R
import app.hommaterial.UiState
import app.hommaterial.str
import kotlinx.coroutines.launch

// Linking the services of the devices that are not SwitchBot, on the home server: Meross with its
// email and password, Tuya / Smart Life with a QR code scanned in its app (web/js/ui/services.js).

@Composable
internal fun MerossSettings(state: UiState, vm: HomeViewModel) {
    var linking by remember { mutableStateOf(false) }
    var unlinking by remember { mutableStateOf(false) }
    val account = state.meross
    if (account != null) {
        Setting(title = str(R.string.meross_linked), text = account)
        Setting(title = str(R.string.meross_unlink), onClick = { unlinking = true })
    } else {
        Setting(title = str(R.string.meross_connect), text = str(R.string.meross_connect_text), onClick = { linking = true })
    }
    if (linking) MerossDialog(vm) { linking = false }
    if (unlinking) {
        ConfirmDialog(
            title = str(R.string.meross_unlink),
            text = str(R.string.meross_unlink_text),
            confirm = str(R.string.meross_unlink),
            onConfirm = vm::disconnectMeross,
            onDismiss = { unlinking = false },
        )
    }
}

@Composable
private fun MerossDialog(vm: HomeViewModel, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var mfa by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(str(R.string.meross_connect)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(str(R.string.meross_how), style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(
                    value = email, onValueChange = { email = it }, label = { Text(str(R.string.meross_email)) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = password, onValueChange = { password = it }, label = { Text(str(R.string.meross_password)) }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = mfa, onValueChange = { mfa = it }, label = { Text(str(R.string.meross_mfa)) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth(),
                    isError = error != null, supportingText = error?.let { { Text(it) } },
                )
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && email.isNotBlank() && password.isNotEmpty(),
                onClick = {
                    busy = true
                    scope.launch {
                        error = vm.connectMeross(email, password, mfa)
                        busy = false
                        if (error == null) onDismiss()
                    }
                },
            ) { Text(str(R.string.meross_link)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(str(R.string.cancel)) } },
    )
}

@Composable
internal fun TuyaSettings(state: UiState, vm: HomeViewModel) {
    var linking by remember { mutableStateOf(false) }
    var unlinking by remember { mutableStateOf(false) }
    val account = state.tuya
    if (account != null) {
        Setting(title = str(R.string.tuya_linked), text = account)
        Setting(title = str(R.string.tuya_unlink), onClick = { unlinking = true })
    } else {
        Setting(title = str(R.string.tuya_connect), text = str(R.string.tuya_connect_text), onClick = { linking = true })
    }
    if (linking) TuyaDialog(vm) { linking = false }
    if (unlinking) {
        ConfirmDialog(
            title = str(R.string.tuya_unlink),
            text = str(R.string.tuya_unlink_text),
            confirm = str(R.string.tuya_unlink),
            onConfirm = vm::disconnectTuya,
            onDismiss = { unlinking = false },
        )
    }
}

/** First the user code of the Smart Life app, then the QR code to scan with it, then a check. */
@Composable
private fun TuyaDialog(vm: HomeViewModel, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf("") }
    var rows by remember { mutableStateOf<List<String>?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(str(if (rows != null) R.string.tuya_scan_title else R.string.tuya_connect)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(str(if (rows != null) R.string.tuya_scan_text else R.string.tuya_how), style = MaterialTheme.typography.bodySmall)
                val qr = rows
                if (qr != null) {
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { QrCode(qr) }
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                } else {
                    OutlinedTextField(
                        value = code, onValueChange = { code = it }, label = { Text(str(R.string.tuya_user_code)) }, singleLine = true,
                        modifier = Modifier.fillMaxWidth(), isError = error != null, supportingText = error?.let { { Text(it) } },
                    )
                }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            if (rows == null) {
                TextButton(enabled = !busy && code.isNotBlank(), onClick = {
                    busy = true
                    error = null
                    scope.launch {
                        val (found, failure) = vm.tuyaQr(code)
                        rows = found
                        error = failure
                        busy = false
                    }
                }) { Text(str(R.string.tuya_show_qr)) }
            } else {
                TextButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        val linked = vm.tuyaPoll()
                        busy = false
                        if (linked) onDismiss() else error = str(R.string.tuya_not_yet)
                    }
                }) { Text(str(R.string.tuya_scanned)) }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(str(R.string.cancel)) } },
    )
}

/** The QR code the server worked out, from its rows of modules ("1" dark), black on white with its quiet zone. */
@Composable
private fun QrCode(rows: List<String>) {
    val description = str(R.string.tuya_scan_title)
    Canvas(
        Modifier
            .size(240.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(Color.White)
            .semantics { contentDescription = description },
    ) {
        val cell = size.width / (rows.size + 8)
        rows.forEachIndexed { y, row ->
            row.forEachIndexed { x, c ->
                if (c == '1') drawRect(Color.Black, Offset((x + 4) * cell, (y + 4) * cell), Size(cell + 0.5f, cell + 0.5f))
            }
        }
    }
}
