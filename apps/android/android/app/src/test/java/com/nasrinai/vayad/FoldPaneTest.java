package com.nasrinai.vayad;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public class FoldPaneTest {
    @Test public void bookUsesTheLargerPaneOrReadingSideOnATie() {
        assertEquals(new FoldPane(0, 420), FoldPane.fit(0, 820, 400, 420, false));
        assertEquals(new FoldPane(420, 0), FoldPane.fit(0, 820, 400, 420, true));
        assertEquals(new FoldPane(310, 0), FoldPane.fit(0, 820, 290, 310, false));
        assertEquals(new FoldPane(0, 350), FoldPane.fit(0, 820, 470, 490, true));
    }

    @Test public void zeroWidthSeparatingCreaseAndCutout() {
        assertEquals(new FoldPane(0, 400), FoldPane.fit(24, 800, 424, 424, false));
        assertEquals(new FoldPane(400, 0), FoldPane.fit(24, 800, 424, 424, true));
    }

    @Test public void keyboardConsumesBottomPaneWithoutShrinkingTopTwice() {
        assertEquals(new FoldPane(0, 416), FoldPane.fit(16, 816, 416, 432, false));
        assertEquals(new FoldPane(0, 96), FoldPane.fit(16, 496, 416, 432, false));
        assertEquals(FoldPane.FULL, FoldPane.fit(16, 400, 416, 432, false));
        assertEquals(FoldPane.FULL, FoldPane.fit(16, 320, 416, 432, false));
    }

    @Test public void rejectStaleOrEmptyLayoutAndSinglePaneWindows() {
        assertEquals(FoldPane.FULL, FoldPane.fit(0, 0, 380, 420, false));
        assertEquals(FoldPane.FULL, FoldPane.fit(0, 380, 380, 420, false));
        assertEquals(FoldPane.FULL, FoldPane.fit(420, 380, 380, 420, false));
        assertEquals(FoldPane.FULL, FoldPane.fit(0, 800, 430, 420, false));
    }
}
