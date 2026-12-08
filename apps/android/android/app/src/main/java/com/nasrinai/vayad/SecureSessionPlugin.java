package com.nasrinai.vayad;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

@CapacitorPlugin(name = "VayadSecureSession")
public class SecureSessionPlugin extends Plugin {
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String ALIAS = "com.nasrinai.vayad.session.v1";
    private static final String RECORD = "encrypted_session";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int NONCE_BYTES = 12;
    private static final int MAX_SESSION_BYTES = 16_384;
    private static final int MAX_ENCODED_LENGTH = (MAX_SESSION_BYTES + NONCE_BYTES + 16 + 2) / 3 * 4;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("vayad_secure_session", Context.MODE_PRIVATE);
    }

    private KeyStore keyStore() throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance(KEYSTORE);
        store.load(null);
        return store;
    }

    private SecretKey key(KeyStore store, boolean create) throws GeneralSecurityException {
        var stored = store.getKey(ALIAS, null);
        if (stored instanceof SecretKey secret) {
            return secret;
        }
        if (!create || stored != null) {
            throw new GeneralSecurityException("Session key unavailable");
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(
            ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build());
        return generator.generateKey();
    }

    @PluginMethod
    public synchronized void read(PluginCall call) {
        String encoded = preferences().getString(RECORD, null);
        if (encoded == null) {
            call.resolve(new JSObject().put("value", JSONObject.NULL));
            return;
        }
        try {
            if (encoded.length() > MAX_ENCODED_LENGTH) {
                throw new GeneralSecurityException("Stored session exceeds the supported size");
            }
            ByteBuffer record = ByteBuffer.wrap(Base64.decode(encoded, Base64.NO_WRAP));
            if (record.remaining() < NONCE_BYTES + 16) {
                throw new GeneralSecurityException("Invalid stored session");
            }
            byte[] nonce = new byte[NONCE_BYTES];
            record.get(nonce);
            byte[] encrypted = new byte[record.remaining()];
            record.get(encrypted);
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, key(keyStore(), false), new GCMParameterSpec(128, nonce));
            call.resolve(new JSObject().put("value", new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException | IOException | IllegalArgumentException error) {
            call.reject("Secure session could not be read", "SESSION_UNAVAILABLE");
        }
    }

    @PluginMethod
    public synchronized void write(PluginCall call) {
        String value = call.getString("value");
        if (value == null || value.isEmpty() || value.length() > MAX_SESSION_BYTES) {
            call.reject("Invalid session data", "INVALID_SESSION");
            return;
        }
        byte[] cleartext = value.getBytes(StandardCharsets.UTF_8);
        if (cleartext.length > MAX_SESSION_BYTES) {
            call.reject("Invalid session data", "INVALID_SESSION");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.ENCRYPT_MODE, key(keyStore(), true));
            byte[] encrypted = cipher.doFinal(cleartext);
            byte[] nonce = cipher.getIV();
            if (nonce.length != NONCE_BYTES) {
                throw new GeneralSecurityException("Invalid session cipher nonce");
            }
            byte[] record = ByteBuffer.allocate(nonce.length + encrypted.length)
                .put(nonce).put(encrypted).array();
            if (!preferences().edit().putString(RECORD, Base64.encodeToString(record, Base64.NO_WRAP)).commit()) {
                throw new IOException("Secure session write failed");
            }
            call.resolve();
        } catch (GeneralSecurityException | IOException error) {
            call.reject("Secure session could not be stored", "SESSION_UNAVAILABLE");
        }
    }

    @PluginMethod
    public synchronized void clear(PluginCall call) {
        try {
            keyStore().deleteEntry(ALIAS);
            if (!preferences().edit().remove(RECORD).commit()) {
                throw new IOException("Secure session removal failed");
            }
            call.resolve();
        } catch (GeneralSecurityException | IOException error) {
            call.reject("Secure session could not be cleared", "SESSION_UNAVAILABLE");
        }
    }
}
