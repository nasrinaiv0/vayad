package com.nasrinai.vayad;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class SharedFilesTest {
    @Rule public TemporaryFolder cache = new TemporaryFolder();

    @Test
    public void eachFileGetsItsOwnFolderInTheSharedPlace() throws IOException {
        long now = System.currentTimeMillis();
        File first = SharedFiles.write(cache.getRoot(), "INV-0104-Dirk.pdf", new byte[] {1, 2}, now);
        File second = SharedFiles.write(cache.getRoot(), "INV-0104-Dirk.pdf", new byte[] {3}, now);
        assertEquals("INV-0104-Dirk.pdf", first.getName());
        assertArrayEquals(new byte[] {1, 2}, Files.readAllBytes(first.toPath()));
        assertNotEquals(first.getParentFile(), second.getParentFile());
        assertEquals(new File(cache.getRoot(), "shared"), first.getParentFile().getParentFile());
    }

    @Test
    public void aFileIsRemovedAfterAnHour() throws IOException {
        long now = System.currentTimeMillis();
        File file = SharedFiles.write(cache.getRoot(), "a.pdf", new byte[] {1}, now);
        SharedFiles.clean(cache.getRoot(), now + SharedFiles.KEPT_MILLIS / 2);
        assertTrue(file.exists());
        SharedFiles.clean(cache.getRoot(), now + 2 * SharedFiles.KEPT_MILLIS);
        assertFalse(file.exists());
        assertFalse(file.getParentFile().exists());
    }

    @Test
    public void aNameCannotLeaveItsFolder() {
        assertThrows(IOException.class, () -> SharedFiles.write(cache.getRoot(), "../up.pdf", new byte[] {1}, 0));
    }
}
