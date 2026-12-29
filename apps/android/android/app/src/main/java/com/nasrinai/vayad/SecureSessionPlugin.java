package com.nasrinai.vayad;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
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
    private static final String PENDING = "pending_provider";
    private static final String RECORD = "encrypted_session";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int NONCE_BYTES = 12;
    private static final int MAX_SESSION_BYTES = 16_384;
    private static final int MAX_ENCODED_LENGTH = (MAX_SESSION_BYTES + NONCE_BYTES + 16 + 2) / 3 * 4;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("vayad_secure_session", Context.MODE_PRIVATE);
    }

    // A checkout is bound to the encrypted record it started with. Neither helper is a bridge method.
    String checkoutSnapshot() {
        return preferences().getString(RECORD, null);
    }

    synchronized String checkoutAccess(String snapshot) throws GeneralSecurityException, IOException, org.json.JSONException {
        if (snapshot == null || !snapshot.equals(checkoutSnapshot())) throw new GeneralSecurityException();
        JSONObject session = new JSONObject(decrypt(snapshot, false));
        if (!(session.opt("expires_at") instanceof Number expiry) || expiry.longValue() <= System.currentTimeMillis() / 1000
                || !(session.opt("access_token") instanceof String access)) throw new GeneralSecurityException();
        return access;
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
            call.resolve(new JSObject().put("value", decrypt(encoded, false)));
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
            if (!preferences().edit().remove(PENDING).putString(RECORD, encrypt(cleartext, false)).commit()) {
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
            if (!preferences().edit().remove(RECORD).remove(PENDING).commit()) {
                throw new IOException("Secure session removal failed");
            }
            call.resolve();
        } catch (GeneralSecurityException | IOException error) {
            call.reject("Secure session could not be cleared", "SESSION_UNAVAILABLE");
        }
    }

    private String decrypt(String encoded, boolean pending) throws GeneralSecurityException, IOException {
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
        if (pending) cipher.updateAAD(PENDING.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
    }

    private String encrypt(byte[] cleartext, boolean pending) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, key(keyStore(), true));
        if (pending) cipher.updateAAD(PENDING.getBytes(StandardCharsets.UTF_8));
        byte[] encrypted = cipher.doFinal(cleartext);
        byte[] nonce = cipher.getIV();
        if (nonce.length != NONCE_BYTES) {
            throw new GeneralSecurityException("Invalid session cipher nonce");
        }
        byte[] record = ByteBuffer.allocate(nonce.length + encrypted.length)
            .put(nonce).put(encrypted).array();
        return Base64.encodeToString(record, Base64.NO_WRAP);
    }

    @PluginMethod
    public synchronized void openProvider(PluginCall call) {
        try {
            ProviderFlow flow = new ProviderFlow(getContext().getPackageName(), call.getString("provider"));
            ((MainActivity)getActivity()).takeProviderResult();
            String pending = System.currentTimeMillis() + ":" + flow.verifier;
            if (!preferences().edit().putString(PENDING, encrypt(pending.getBytes(StandardCharsets.UTF_8), true)).commit()) {
                throw new IOException();
            }
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(flow.url)).addCategory(Intent.CATEGORY_BROWSABLE));
            call.resolve();
        } catch (GeneralSecurityException | IOException | RuntimeException error) {
            preferences().edit().remove(PENDING).apply();
            call.reject("Could not start browser sign-in");
        }
    }

    @PluginMethod
    public synchronized void cancelProvider(PluginCall call) {
        ((MainActivity)getActivity()).takeProviderResult();
        if (preferences().edit().remove(PENDING).commit()) call.resolve();
        else call.reject("Could not cancel browser sign-in");
    }

    @PluginMethod
    public synchronized void takeProvider(PluginCall call) {
        try {
            String code = ((MainActivity)getActivity()).takeProviderResult();
            String pending = preferences().getString(PENDING, null);
            if (code == null || pending == null) {
                call.resolve(new JSObject());
                return;
            }
            if (!preferences().edit().remove(PENDING).commit()) throw new IOException();
            String verifier = ProviderFlow.restore(decrypt(pending, true), System.currentTimeMillis());
            if (code.isEmpty() || verifier == null) {
                call.resolve(new JSObject().put("retry", true));
                return;
            }
            call.resolve(new JSObject().put("code", code).put("verifier", verifier));
        } catch (GeneralSecurityException | IOException | RuntimeException error) {
            call.reject("Could not restore browser sign-in");
        }
    }
}
