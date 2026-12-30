package com.nasrinai.vayad;

import static com.android.billingclient.api.ProductDetails.RecurrenceMode.*;
import static com.android.billingclient.api.Purchase.PurchaseState.*;
import static org.junit.Assert.*;
import com.android.billingclient.api.Purchase;
import java.util.List;
import org.junit.Test;

public class PlayCheckoutTest {
    private static final String APP = "com.nasrinai.vayad";
    private static final String PLAY = "com.android.vending";
    private static final String HOME = "https://vayad.nasrinai.com/";
    private static final String PRODUCT = "vayad_premium";
    private static final Purchase.Product ITEM = new Purchase.Product(PRODUCT, 1);
    private static final Purchase.Product OTHER = new Purchase.Product("other", 1);
    private static final String ACCOUNT = "a7".repeat(32);
    private static final String PRICE = "4,99\u00a0€";
    private static final PlayCheckout.Offer MONTH = new PlayCheckout.Offer(
        "month-1", "month-offer", "P1M", INFINITE_RECURRING, 4990000, PRICE);
    private static final PlayCheckout.Offer YEAR = new PlayCheckout.Offer(
        "year-1", "year-offer", "P1Y", INFINITE_RECURRING, 49990000, "49,99\u00a0€");
    private final PlayCheckout checkout = new PlayCheckout("test", null, PRODUCT, "month-1", "year-1", ACCOUNT);

    @Test public void onlyTheReleaseAppFromPlayAndTheBundledPageCanStartCheckout() {
        assertTrue(PlayCheckout.allowed(APP, PLAY, HOME));
        assertTrue(PlayCheckout.allowed(APP, PLAY, HOME + "#plans"));
        assertFalse(PlayCheckout.allowed(APP + ".debug", PLAY, HOME));
        for (String installer : new String[]{null, "", "com.android.vending.fake", "com.android.shell"}) {
            assertFalse(PlayCheckout.allowed(APP, installer, HOME));
        }
        for (String url : new String[]{null, "", "file:///index.html", "http://vayad.nasrinai.com/",
                "https://vayad.nasrinai.com.fake/", "https://vayad.nasrinai.com@other.test/",
                "https://vayad.nasrinai.com:3000/", HOME + "terms/", HOME + "api/v1/store/catalog"}) {
            assertFalse(PlayCheckout.allowed(APP, PLAY, url));
        }
    }

    @Test public void rejectsInvalidOrAmbiguousCatalogInput() {
        for (String product : new String[]{null, "", "a".repeat(41), "Product", "../other", "product\n"}) {
            assertThrows(IllegalArgumentException.class, () -> new PlayCheckout("test", null, product, "m", "a", ACCOUNT));
        }
        for (String plan : new String[]{null, "", "M", "1".repeat(64), "-monthly", "m_1", "m.a", "m\n"}) {
            assertThrows(IllegalArgumentException.class, () -> new PlayCheckout("test", null, PRODUCT, plan, "a", ACCOUNT));
            assertThrows(IllegalArgumentException.class, () -> new PlayCheckout("test", null, PRODUCT, "m", plan, ACCOUNT));
        }
        assertThrows(IllegalArgumentException.class, () -> new PlayCheckout("test", null, PRODUCT, "m", "m", ACCOUNT));
        for (String account : new String[]{null, "", ACCOUNT + "1", ACCOUNT.substring(1), "g".repeat(64), "A".repeat(64)}) {
            assertThrows(IllegalArgumentException.class, () -> new PlayCheckout("test", null, PRODUCT, "m", "a", account));
        }
    }

    @Test public void serverMustEnableTheExactCatalogForThisAccount() {
        assertTrue(checkout.matches("test", null, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertFalse(checkout.matches("off", null, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertFalse(checkout.matches("test", null, "apple", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertFalse(checkout.matches("test", null, "play", PRODUCT + "_2", "month-1", "year-1", ACCOUNT));
        assertFalse(checkout.matches("test", null, "play", PRODUCT, "monthly", "year-1", ACCOUNT));
        assertFalse(checkout.matches("test", null, "play", PRODUCT, "month-1", "annual", ACCOUNT));
        assertFalse(checkout.matches("test", null, "play", PRODUCT, "month-1", "year-1", "b".repeat(64)));
    }

    @Test public void theServerAndTheBridgeMustAgreeOnTheTrackAndPermissionToBuy() {
        var live = new PlayCheckout("live", true, PRODUCT, "month-1", "year-1", ACCOUNT);
        assertTrue(live.matches("live", true, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertFalse(live.matches("live", false, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertFalse(live.matches("live", null, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertFalse(live.matches("test", null, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertFalse(checkout.matches("live", true, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        for (String mode : new String[]{null, "", "off", "LIVE", "real"}) {
            assertThrows(IllegalArgumentException.class,
                () -> new PlayCheckout(mode, true, PRODUCT, "month-1", "year-1", ACCOUNT));
        }
        for (Object flag : new Object[]{null, 1, "true", "false", "1"}) {
            assertThrows(IllegalArgumentException.class,
                () -> new PlayCheckout("live", flag, PRODUCT, "month-1", "year-1", ACCOUNT));
        }
        assertThrows(IllegalArgumentException.class,
            () -> new PlayCheckout("test", true, PRODUCT, "month-1", "year-1", ACCOUNT));
    }

    @Test public void aRestoreOnlyCatalogCannotOfferPricesOrOpenThePlaySheet() {
        var restore = new PlayCheckout("live", false, PRODUCT, "month-1", "year-1", ACCOUNT);
        assertTrue(restore.matches("live", false, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertFalse(restore.matches("live", true, "play", PRODUCT, "month-1", "year-1", ACCOUNT));
        assertThrows(IllegalArgumentException.class, () -> restore.prices(List.of(YEAR, MONTH)));
        assertEquals("purchased", restore.purchase(APP, List.of(ITEM), ACCOUNT, PURCHASED, "old").status);
        var enabled = new PlayCheckout("live", true, PRODUCT, "month-1", "year-1", ACCOUNT);
        assertEquals("month-offer", enabled.prices(List.of(YEAR, MONTH)).token("monthly", PRICE));
    }

    @Test public void exactLocalizedPriceAndPlanAreRequiredToLaunchTheSheet() {
        var prices = checkout.prices(List.of(YEAR, MONTH));
        assertEquals(PRICE, prices.monthly().price());
        assertEquals("month-offer", prices.token("monthly", PRICE));
        assertEquals("year-offer", prices.token("annual", YEAR.price()));
        assertNull(prices.token("monthly", PRICE.replace('\u00a0', ' ')));
        assertNull(prices.token("monthly", YEAR.price()));
        for (String plan : new String[]{null, "", "MONTHLY", "month-1", "weekly"}) {
            assertThrows(IllegalArgumentException.class, () -> prices.token(plan, PRICE));
        }
        for (String price : new String[]{null, "", " ", "x".repeat(129), PRICE + "\n"}) {
            assertThrows(IllegalArgumentException.class, () -> prices.token("annual", price));
        }
    }

    @Test public void bothPlansMustBeDistinctUnambiguousAndPaidRecurring() {
        assertThrows(IllegalArgumentException.class, () -> checkout.prices(List.of(YEAR)));
        assertThrows(IllegalArgumentException.class, () -> checkout.prices(List.of(MONTH)));
        assertThrows(IllegalArgumentException.class, () -> checkout.prices(List.of(MONTH, YEAR, MONTH)));
        for (var other : List.of(
                new PlayCheckout.Offer("monthly", "x", "P1M", INFINITE_RECURRING, 1, PRICE),
                new PlayCheckout.Offer("month-1", "", "P1M", INFINITE_RECURRING, 1, PRICE),
                new PlayCheckout.Offer("month-1", "year-offer", "P1M", INFINITE_RECURRING, 1, PRICE),
                new PlayCheckout.Offer("month-1", "x", "P1Y", INFINITE_RECURRING, 1, PRICE),
                new PlayCheckout.Offer("month-1", "x", "P1M", INFINITE_RECURRING, 0, PRICE),
                new PlayCheckout.Offer("month-1", "x", "P1M", INFINITE_RECURRING, 1, ""),
                new PlayCheckout.Offer("month-1", "x", "P1M", FINITE_RECURRING, 1, PRICE),
                new PlayCheckout.Offer("month-1", "x", "P1M", NON_RECURRING, 1, PRICE))) {
            assertThrows(IllegalArgumentException.class, () -> checkout.prices(List.of(other, YEAR)));
        }
    }

    @Test public void noWrongAccountOrPendingTokenCrossesTheBridge() {
        for (String account : new String[]{null, "", "b".repeat(64)}) {
            var wrong = checkout.purchase(APP, List.of(ITEM), account, PURCHASED, "other");
            assertEquals("wrongAccount", wrong.status);
            assertNull(wrong.token);
        }
        var pending = checkout.purchase(APP, List.of(ITEM), ACCOUNT, PENDING, "pending-token");
        assertEquals("pending", pending.status);
        assertNull(pending.token);
        var paid = checkout.purchase(APP, List.of(ITEM), ACCOUNT, PURCHASED, "sample.A-1_~");
        assertEquals("purchased", paid.status);
        assertEquals("sample.A-1_~", paid.token);
        assertFalse(paid.toString().contains(paid.token));
    }

    @Test public void rejectOtherPackagesMixedProductsUnknownStatesAndMalformedTokens() {
        assertThrows(IllegalArgumentException.class,
            () -> checkout.purchase(APP + ".debug", List.of(ITEM), ACCOUNT, PURCHASED, "ok"));
        assertThrows(IllegalArgumentException.class,
            () -> checkout.purchase(APP, List.of(ITEM, OTHER), ACCOUNT, PURCHASED, "ok"));
        assertThrows(IllegalArgumentException.class,
            () -> checkout.purchase(APP, List.of(OTHER), ACCOUNT, PURCHASED, "ok"));
        assertThrows(IllegalArgumentException.class,
            () -> checkout.purchase(APP, List.of(new Purchase.Product(PRODUCT, 2)), ACCOUNT, PURCHASED, "ok"));
        assertThrows(IllegalArgumentException.class,
            () -> checkout.purchase(APP, List.of(ITEM), ACCOUNT, UNSPECIFIED_STATE, "ok"));
        for (String token : new String[]{null, "", ".", "..", "a/b", "token\n", "a".repeat(4097)}) {
            assertThrows(IllegalArgumentException.class,
                () -> checkout.purchase(APP, List.of(ITEM), ACCOUNT, PURCHASED, token));
        }
    }
}
