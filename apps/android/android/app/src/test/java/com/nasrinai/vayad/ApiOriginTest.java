package com.nasrinai.vayad;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

public class ApiOriginTest {
    @Test
    public void onlyExactFirstPartyDocumentsUsePackagedHtml() {
        for (String page : new String[]{"terms", "privacy", "retention", "support", "delete-account"}) {
            org.junit.Assert.assertEquals("public/" + page + "/index.html",
                ApiOrigin.document("https://vayad.nasrinai.com/" + page + "/?locale=en#section-1"));
            org.junit.Assert.assertEquals("public/" + page + "/index.html",
                ApiOrigin.document("https://vayad.nasrinai.com/" + page));
        }
        for (String invalid : new String[]{"https://other.test/privacy", "https://vayad.nasrinai.com/%70rivacy",
                "https://vayad.nasrinai.com/terms/../privacy", "https://vayad.nasrinai.com/api/v1/terms",
                "http://vayad.nasrinai.com/privacy", "https://user@vayad.nasrinai.com/privacy",
                "https://vayad.nasrinai.com:8443/privacy", "https://vayad.nasrinai.com/privacy.html"}) {
            org.junit.Assert.assertNull(ApiOrigin.document(invalid));
        }
    }

    @Test
    public void onlyTheExactGuestDownloadUsesNetwork() {
        String guest = "https://vayad.nasrinai.com/api/v1/guest/";
        assertTrue(ApiOrigin.isApiRequest(guest + "review"));
        assertTrue(ApiOrigin.isApiRequest(guest + "invoice.pdf"));
        for (String other : new String[]{"invoice.html", "invoice.pdf?template=VAY-002", "invoice.pdf#copy",
                "invoice.pdf/", "Invoice.pdf", "draft.pdf", "a/invoice.pdf", "invoice%2Epdf"}) {
            assertFalse(ApiOrigin.isApiRequest(guest + other));
        }
        assertFalse(ApiOrigin.isApiRequest("https://other.example/api/v1/guest/invoice.pdf"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/templates/invoice.pdf"));
    }

    @Test
    public void onlyApprovedApiRequestsUseNetwork() {
        assertTrue(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/draft/quote"));
        assertTrue(ApiOrigin.isApiRequest("https://vayad.nasrinai.com:443/api/v1/personal/records/drafts?after=value"));
        assertTrue(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/templates/VAY-001/draft.pdf?orientation=portrait"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/templates/VAY-001/draft.html"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/templates/../draft.pdf"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/files/draft.pdf"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/"));
        assertFalse(ApiOrigin.isApiRequest("http://vayad.nasrinai.com/api/v1/health"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com:9999/api/v1/health"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com.example/api/v1/health"));
        assertFalse(ApiOrigin.isApiRequest("https://example.test@vayad.nasrinai.com/api/v1/health"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/../login"));
        assertFalse(ApiOrigin.isApiRequest("https://vayad.nasrinai.com/api/v1/%2E%2E/login"));
    }
}
