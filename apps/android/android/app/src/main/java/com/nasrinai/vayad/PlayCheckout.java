package com.nasrinai.vayad;

import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import java.util.List;
import java.util.Objects;

/** One request for the two base plans in the signed-in user’s private catalog. */
final class PlayCheckout {
    static final String APP = "com.nasrinai.vayad";
    static final String ORIGIN = "https://vayad.nasrinai.com";
    private static final String PLAN = "[a-z0-9][a-z0-9-]{0,62}";
    private final String mode;
    private final Boolean purchasable;
    final String product;
    final String account;
    private final String monthly;
    private final String annual;

    static boolean allowed(String app, String installer, String page) {
        return APP.equals(app) && "com.android.vending".equals(installer) && ApiOrigin.appPage(page);
    }

    PlayCheckout(String mode, Object purchasable, String product, String monthly, String annual, String account) {
        // Only the original test contract omits the sales switch. Live always has an explicit boolean.
        if (("test".equals(mode) && purchasable == null) || ("live".equals(mode) && purchasable instanceof Boolean)) {
            this.mode = mode;
            this.purchasable = (Boolean) purchasable;
        } else throw new IllegalArgumentException();
        if (product == null || !product.matches("[a-z0-9][a-z0-9._]{0,39}")
                || monthly == null || !monthly.matches(PLAN) || monthly.equals(annual)
                || annual == null || !annual.matches(PLAN)
                || account == null || !account.matches("[a-f0-9]{64}")) throw new IllegalArgumentException();
        this.product = product;
        this.monthly = monthly;
        this.annual = annual;
        this.account = account;
    }

    boolean matches(Object mode, Boolean purchasable, Object store, Object product, Object monthly, Object annual, Object account) {
        return this.mode.equals(mode) && Objects.equals(this.purchasable, purchasable)
            && "play".equals(store) && this.product.equals(product)
            && this.monthly.equals(monthly) && this.annual.equals(annual) && this.account.equals(account);
    }

    boolean canBuy() {
        return !Boolean.FALSE.equals(purchasable);
    }

    private static boolean validPrice(String price) {
        return price != null && price.length() <= 128 && !price.trim().isEmpty()
            && price.codePoints().noneMatch(Character::isISOControl);
    }

    static void checkSelection(String plan, String price) {
        if (!("monthly".equals(plan) || "annual".equals(plan)) || !validPrice(price)) {
            throw new IllegalArgumentException();
        }
    }

    record Offer(String base, String token, String period, int recurrence, long micros, String price) {}

    record Prices(Offer monthly, Offer annual) {
        String token(String plan, String price) {
            checkSelection(plan, price);
            Offer selected = "monthly".equals(plan) ? monthly : annual;
            return selected.price.equals(price) ? selected.token : null;
        }
    }

    Prices prices(List<Offer> offers) {
        if (!canBuy()) throw new IllegalArgumentException();
        Offer month = null;
        Offer year = null;
        for (Offer offer : offers) {
            if (!monthly.equals(offer.base) && !annual.equals(offer.base)) continue;
            boolean isMonth = monthly.equals(offer.base);
            if ((isMonth ? month : year) != null || !(isMonth ? "P1M" : "P1Y").equals(offer.period)
                    || offer.recurrence != ProductDetails.RecurrenceMode.INFINITE_RECURRING
                    || offer.micros <= 0 || !validPrice(offer.price)
                    || offer.token == null || offer.token.trim().isEmpty()) throw new IllegalArgumentException();
            if (isMonth) month = offer;
            else year = offer;
        }
        if (month == null || year == null || month.token.equals(year.token)) throw new IllegalArgumentException();
        return new Prices(month, year);
    }

    // A token is only a lookup key for server verification. Never serialize it into diagnostics.
    static final class Result {
        final String status;
        final String token;

        Result(String status) {
            this(status, null);
        }

        private Result(String status, String token) {
            this.status = status;
            this.token = token;
        }
    }

    Result purchase(String app, List<Purchase.Product> products, String binding, int state, String token) {
        if (!APP.equals(app) || products.size() != 1 || !product.equals(products.get(0).getProductId())
                || products.get(0).getQuantity() != 1) {
            throw new IllegalArgumentException();
        }
        if (!account.equals(binding)) return new Result("wrongAccount");
        if (state == Purchase.PurchaseState.PENDING) return new Result("pending");
        if (state != Purchase.PurchaseState.PURCHASED || token == null || token.equals(".") || token.equals("..")
                || !token.matches("[A-Za-z0-9._~-]{1,4096}")) throw new IllegalArgumentException();
        return new Result("purchased", token);
    }
}
