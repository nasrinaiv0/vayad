package com.nasrinai.vayad;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

public class ApiOriginTest {
    @Test
    public void onlyApprovedApiRequestsUseNetwork() {
        assertTrue(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/draft/quote"));
        assertTrue(ApiOrigin.isApiRequest("https://vayad.nasrinai.com:443/api/v1/personal/records/drafts?after=value"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/"));
        assertFalse(ApiOrigin.isApiRequest("http://vayad.nasrinai.com/api/v1/health"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com:9999/api/v1/health"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com.example/api/v1/health"));
        assertFalse(ApiOrigin.isApiRequest("https://example.test@vayad.nasrinai.com/api/v1/health"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/../login"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/%2E%2E/login"));
    }
}
