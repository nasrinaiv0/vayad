package com.nasrinai.vayad;

import static org.junit.Assert.*;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.Set;
import org.junit.Test;

public class PlayCheckoutPluginTest {
    @Test public void onlyThreeOperationsAreExposedAndSessionHelpersArePrivateToAndroid() {
        Class<?> plugin = PlayCheckoutPlugin.class;
        assertEquals("VayadPlayCheckout", plugin.getAnnotation(CapacitorPlugin.class).name());
        var exposed = new HashSet<String>();
        for (var method : plugin.getDeclaredMethods()) {
            if (method.getAnnotation(PluginMethod.class) == null) continue;
            assertArrayEquals(new Class<?>[]{PluginCall.class}, method.getParameterTypes());
            exposed.add(method.getName());
        }
        assertEquals(Set.of("offers", "buy", "restore"), exposed);
        for (var method : SecureSessionPlugin.class.getDeclaredMethods()) {
            if (method.getName().startsWith("checkout")) assertNull(method.getAnnotation(PluginMethod.class));
        }
    }

    @Test public void onlyStandardBasePlansWithOnePhaseAreEligible() {
        assertTrue(PlayCheckoutPlugin.basePlan(null, false, false, 1));
        assertFalse(PlayCheckoutPlugin.basePlan("promotion", false, false, 1));
        assertFalse(PlayCheckoutPlugin.basePlan(null, false, false, 2));
        assertFalse(PlayCheckoutPlugin.basePlan(null, false, false, 0));
        assertFalse(PlayCheckoutPlugin.basePlan(null, true, false, 1));
        assertFalse(PlayCheckoutPlugin.basePlan(null, false, true, 1));
    }
}
