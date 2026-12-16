# Capacitor loads plugin methods through their annotations.
-keepclassmembers class com.nasrinai.vayad.SecureSessionPlugin {
    @com.getcapacitor.PluginMethod <methods>;
}

-keepclassmembers class com.nasrinai.vayad.InvoicePdfPlugin {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}
