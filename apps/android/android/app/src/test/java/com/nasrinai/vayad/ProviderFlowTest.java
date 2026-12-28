package com.nasrinai.vayad;

import static org.junit.Assert.*;
import org.junit.Test;

public class ProviderFlowTest {
    private static final String APP = "com.nasrinai.vayad";
    private static final String RETURN = APP + "://signed-in";
    @Test public void onlyTheExactAppReturnAndOneCodeAreAccepted() {
        assertEquals("a-b_1", ProviderFlow.code(APP, RETURN + "?code=a-b_1"));
        for (String raw : new String[]{RETURN, RETURN + "?code=", RETURN + "?code=a&code=b",
            RETURN + "?code=a#access_token=b", RETURN + "?code=a&error=denied",
            RETURN + "/other?code=x", RETURN + "@host?code=x", RETURN + ".fake?code=x",
            "https://signed-in?code=x", APP + ".debug://signed-in?code=x", RETURN + "?code=%23"}) {
            assertNull(ProviderFlow.code(APP, raw));
        }
    }
    @Test public void fixedProviderAndRedirectAndFreshVerifier() throws Exception {
        ProviderFlow google = new ProviderFlow(APP, "google");
        assertTrue(google.url.startsWith("https://zeuvupohuhhmlwhcomnb.supabase.co/auth/v1/authorize?provider=google&"));
        assertTrue(google.url.contains("redirect_to=com.nasrinai.vayad%3A%2F%2Fsigned-in"));
        assertTrue(google.url.contains("code_challenge_method=s256"));
        assertTrue(google.url.endsWith("prompt=select_account"));
        assertFalse(google.url.contains(google.verifier));
        assertNotEquals(google.verifier,new ProviderFlow(APP,"google").verifier);
        assertTrue(new ProviderFlow(APP+".debug","apple").url.contains("scopes=name%20email"));
        assertThrows(IllegalArgumentException.class, () -> new ProviderFlow(APP, "google&redirect_to=x"));
        assertEquals(google.verifier, ProviderFlow.restore("100:"+google.verifier,101));
        assertNull(ProviderFlow.restore("100:"+google.verifier,600100));
        assertNull(ProviderFlow.restore("100:"+google.verifier,99));
        assertNull(ProviderFlow.restore("malformed",101));
    }
}
