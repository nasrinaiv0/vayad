package com.nasrinai.vayad;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertThrows;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.junit.Test;

public class InvoicePdfTest {
    @Test
    public void incompleteOversizedAndNonPdfFilesAreRejected() {
        byte[] valid = "%PDF-1.4\ncontent\n%%EOF\n".getBytes(StandardCharsets.US_ASCII);
        assertArrayEquals(valid, InvoicePdf.decode(Base64.getEncoder().encodeToString(valid)));
        for (String invalid : new String[] {"", "%PDF-1.4", "text document %%EOF", "%PDF-1.4\n%%EOF\nmore"}) {
            String value = Base64.getEncoder().encodeToString(invalid.getBytes(StandardCharsets.US_ASCII));
            assertThrows(IllegalArgumentException.class, () -> InvoicePdf.decode(value));
        }
        assertThrows(IllegalArgumentException.class, () -> InvoicePdf.decode(null));
        assertThrows(IllegalArgumentException.class, () -> InvoicePdf.decode("?bad?"));
        assertThrows(IllegalArgumentException.class, () -> InvoicePdf.decode("1".repeat(16 * 1024 * 1024 + 1)));
    }
}
