package com.nasrinai.vayad;

import static com.android.billingclient.api.BillingClient.BillingResponseCode.*;
import static com.android.billingclient.api.BillingClient.ProductType.SUBS;

import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.Keep;
import androidx.lifecycle.Lifecycle;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;

/** Both tracks use the private catalog. Only the server may verify, acknowledge and grant access. */
@Keep
@CapacitorPlugin(name = "VayadPlayCheckout")
public final class PlayCheckoutPlugin extends Plugin {
    private static final String ERROR_MESSAGE = "Google Play checkout is unavailable.";
    private static final int REQUEST_LIMIT = 25_000;
    private static final int SHEET_LIMIT = 180_000;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Attempt current;

    private enum Action { OFFERS, BUY, RESTORE }
    private enum Step { CATALOG, CONNECT, OWNED, DETAILS, SHEET, RECOVER }

    @PluginMethod
    public void offers(PluginCall call) {
        start(call, Action.OFFERS);
    }

    @PluginMethod
    public void buy(PluginCall call) {
        start(call, Action.BUY);
    }

    @PluginMethod
    public void restore(PluginCall call) {
        start(call, Action.RESTORE);
    }

    @SuppressWarnings("deprecation")
    private String installer() throws PackageManager.NameNotFoundException {
        PackageManager manager = getContext().getPackageManager();
        String app = getContext().getPackageName();
        if (Build.VERSION.SDK_INT >= 30) return manager.getInstallSourceInfo(app).getInstallingPackageName();
        return manager.getInstallerPackageName(app);
    }

    private void start(PluginCall call, Action action) {
        main.post(() -> {
            if (current != null || worker.isShutdown()) {
                call.reject(ERROR_MESSAGE);
                return;
            }
            try {
                current = new Attempt(call, action);
                current.run(current::authorize);
            } catch (PackageManager.NameNotFoundException | RuntimeException error) {
                call.reject(ERROR_MESSAGE);
            }
        });
    }

    static boolean basePlan(String offerId, boolean installment, boolean transition, int phases) {
        return offerId == null && !installment && !transition && phases == 1;
    }

    // All callbacks return to the main thread. Each client and its listeners belong to just one call.
    private final class Attempt implements BillingClientStateListener {
        final PluginCall call;
        final Action action;
        final PlayCheckout checkout;
        final String source;
        final SecureSessionPlugin vault;
        final String session;
        final Runnable timeout = this::fail;
        private volatile Step step = Step.CATALOG;
        private final Runnable resume = () -> {
            if (step == Step.SHEET) run(() -> owned(false));
        };
        private BillingClient billing;

        Attempt(PluginCall call, Action action) throws PackageManager.NameNotFoundException {
            this.call = call;
            this.action = action;
            var data = call.getData();
            int count = action == Action.BUY ? 8 : 6;
            if (data.has("purchasable")) count++;
            if (!"play".equals(call.getString("store")) || data.length() != count) throw new IllegalArgumentException();
            checkout = new PlayCheckout(call.getString("mode"), data.opt("purchasable"), call.getString("product"),
                call.getString("monthly"), call.getString("annual"), call.getString("account"));
            if (action != Action.RESTORE && !checkout.canBuy()) throw new IllegalArgumentException();
            if (action == Action.BUY) PlayCheckout.checkSelection(call.getString("plan"), call.getString("price"));
            source = installer();
            vault = (SecureSessionPlugin) bridge.getPlugin("VayadSecureSession").getInstance();
            session = vault.checkoutSnapshot();
        }

        private void run(Runnable callback) {
            if (current != this) return;
            try {
                if (getActivity().isDestroyed() || getActivity().isFinishing() || bridge.getServerUrl() != null
                        || !PlayCheckout.allowed(getContext().getPackageName(), source, bridge.getWebView().getUrl())
                        || session == null || !session.equals(vault.checkoutSnapshot())) {
                    fail();
                    return;
                }
                callback.run();
            } catch (RuntimeException error) {
                fail();
            }
        }

        private void next(Step expected, Runnable callback) {
            if (step != expected) return;
            main.post(() -> {
                if (step == expected) run(callback);
            });
        }

        private void authorize() {
            main.postDelayed(timeout, REQUEST_LIMIT);
            worker.execute(() -> {
                try {
                    if (PlayCatalog.approved(checkout, vault.checkoutAccess(session))) {
                        next(Step.CATALOG, this::connect);
                        return;
                    }
                } catch (GeneralSecurityException | IOException | JSONException | RuntimeException error) {
                    // Never send network, vault or store diagnostics through the bridge.
                }
                main.post(this::fail);
            });
        }

        private void connect() {
            step = Step.CONNECT;
            billing = BillingClient.newBuilder(getContext())
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .setListener((result, purchases) -> next(Step.SHEET, () -> updated(result, purchases)))
                .build();
            billing.startConnection(this);
        }

        @Override
        public void onBillingSetupFinished(BillingResult result) {
            next(Step.CONNECT, () -> {
                if (result.getResponseCode() != OK) fail();
                else if (action == Action.OFFERS) details();
                else owned(action == Action.BUY);
            });
        }

        @Override
        public void onBillingServiceDisconnected() {
            main.post(this::fail);
        }

        // A purchase can finish while the app is closed. Recover it before opening another sheet.
        private void owned(boolean allowBuy) {
            if (step == Step.SHEET) {
                main.removeCallbacks(timeout);
                main.postDelayed(timeout, REQUEST_LIMIT);
            }
            Step query = allowBuy ? Step.OWNED : Step.RECOVER;
            step = query;
            var params = QueryPurchasesParams.newBuilder().setProductType(SUBS).build();
            billing.queryPurchasesAsync(params, (result, purchases) -> next(query, () -> {
                if (result.getResponseCode() != OK) {
                    fail();
                    return;
                }
                var purchase = matching(purchases);
                if (purchase != null) finish(purchase);
                else if (allowBuy) details();
                else finish(new PlayCheckout.Result("empty"));
            }));
        }

        private PlayCheckout.Result matching(List<Purchase> purchases) {
            PlayCheckout.Result found = null;
            for (var purchase : purchases) {
                var products = purchase.getProductsList();
                if (products.stream().noneMatch(item -> checkout.product.equals(item.getProductId()))) continue;
                if (found != null || purchase.isSuspended() || purchase.getPendingPurchaseUpdate() != null) {
                    throw new IllegalArgumentException();
                }
                var ids = purchase.getAccountIdentifiers();
                found = checkout.purchase(purchase.getPackageName(), products,
                    ids == null ? null : ids.getObfuscatedAccountId(), purchase.getPurchaseState(),
                    purchase.getPurchaseToken());
            }
            return found;
        }

        private void details() {
            step = Step.DETAILS;
            var product = QueryProductDetailsParams.Product.newBuilder()
                .setProductType(SUBS).setProductId(checkout.product).build();
            var query = QueryProductDetailsParams.newBuilder().setProductList(Collections.singletonList(product)).build();
            billing.queryProductDetailsAsync(query, (result, data) -> next(Step.DETAILS, () -> {
                if (result.getResponseCode() != OK || !data.getUnfetchedProductList().isEmpty()
                        || data.getProductDetailsList().size() != 1) fail();
                else quote(data.getProductDetailsList().get(0));
            }));
        }

        private void quote(ProductDetails product) {
            if (!SUBS.equals(product.getProductType()) || !checkout.product.equals(product.getProductId())
                    || (!product.getPackageName().isEmpty() && !PlayCheckout.APP.equals(product.getPackageName()))) {
                fail();
                return;
            }
            var offers = new ArrayList<PlayCheckout.Offer>();
            for (var offer : product.getSubscriptionOfferDetails()) {
                var phases = offer.getPricingPhases().getPricingPhaseList();
                if (!basePlan(offer.getOfferId(), offer.getInstallmentPlanDetails() != null,
                        offer.getTransitionPlanDetails() != null, phases.size())) continue;
                var phase = phases.get(0);
                offers.add(new PlayCheckout.Offer(offer.getBasePlanId(), offer.getOfferToken(), phase.getBillingPeriod(),
                    phase.getRecurrenceMode(), phase.getPriceAmountMicros(), phase.getFormattedPrice()));
            }
            var prices = checkout.prices(offers);
            if (action == Action.OFFERS) {
                complete(new JSObject().put("monthly", prices.monthly().price()).put("annual", prices.annual().price()));
                return;
            }
            String token = prices.token(call.getString("plan"), call.getString("price"));
            if (token == null) finish(new PlayCheckout.Result("changed"));
            else launch(product, token);
        }

        private void launch(ProductDetails product, String offerToken) {
            if (!getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                fail();
                return;
            }
            var item = BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(product).setOfferToken(offerToken).build();
            var flow = BillingFlowParams.newBuilder().setProductDetailsParamsList(Collections.singletonList(item))
                .setObfuscatedAccountId(checkout.account).build();
            step = Step.SHEET;
            main.removeCallbacks(timeout);
            main.postDelayed(timeout, SHEET_LIMIT);
            var result = billing.launchBillingFlow(getActivity(), flow);
            if (result.getResponseCode() != OK) updated(result, null);
        }

        private void updated(BillingResult result, List<Purchase> purchases) {
            switch (result.getResponseCode()) {
                case USER_CANCELED -> finish(new PlayCheckout.Result("cancelled"));
                case ITEM_ALREADY_OWNED -> owned(false);
                case OK -> {
                    var purchase = purchases == null ? null : matching(purchases);
                    if (purchase != null) finish(purchase);
                    else if (purchases == null || purchases.isEmpty()) owned(false);
                }
                default -> fail();
            }
        }

        private void finish(PlayCheckout.Result result) {
            var data = new JSObject().put("status", result.status);
            if (result.token != null) data.put("token", result.token);
            complete(data);
        }

        private void fail() {
            complete(null);
        }

        private void complete(JSObject data) {
            if (current != this) return;
            current = null;
            main.removeCallbacks(timeout);
            main.removeCallbacks(resume);
            try {
                if (billing != null) billing.endConnection();
            } catch (RuntimeException error) {
                data = null;
            }
            if (data == null) call.reject(ERROR_MESSAGE);
            else call.resolve(data);
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        // Play normally delivers the result as the sheet closes. Recover a missed callback without a second buy.
        if (current != null && current.step == Step.SHEET) {
            main.removeCallbacks(current.resume);
            main.postDelayed(current.resume, 2_000);
        }
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
        if (current != null) current.fail();
        super.handleOnDestroy();
    }
}
