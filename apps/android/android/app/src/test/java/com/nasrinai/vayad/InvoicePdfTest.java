package com.nasrinai.vayad;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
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

    @Test
    public void onlyPlainTextOfASensibleLengthIsHandedOver() {
        assertEquals("Hi Dirk,\nINV-0104", InvoicePdf.words("Hi Dirk,\nINV-0104", 100));
        assertNull(InvoicePdf.words(null, 100));
        assertNull(InvoicePdf.words(" \n", 100));
        assertThrows(IllegalArgumentException.class, () -> InvoicePdf.words("x".repeat(101), 100));
        assertThrows(IllegalArgumentException.class, () -> InvoicePdf.words("a\0b", 100));
    }

    @Test
    public void theSuggestedNameIsAPlainPdfName() {
        for (String name : new String[] {"EST-7-Dirk.pdf", "INV-0104-Café-Müller.pdf", "請求書-7.pdf"}) {
            assertEquals(name, InvoicePdf.fileName(name));
        }
        for (String unsafe : new String[] {null, "", ".pdf", ".hidden.pdf", "../up.pdf", "a/b.pdf", "a\\b.pdf", "a:b.pdf",
                "line\nbreak.pdf", "\u202egnp.pdf", "invoice.pdf.exe", "invoice", "x".repeat(117) + ".pdf"}) {
            assertEquals("invoice.pdf", InvoicePdf.fileName(unsafe));
        }
    }
}
