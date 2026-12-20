package com.herogames.slimewar;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/** An offline host for the same built game used by the browser edition. */
public final class MainActivity extends Activity {
    private static final int BACKGROUND = Color.rgb(16, 32, 25);
    private FrameLayout root;
    private WebView game;
    private boolean foreground;
    private OnBackInvokedCallback backCallback;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        setContentView(root);
        installInsets();
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = this::returnToMenu;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
        openGame();
    }

    private void installInsets() {
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets edges = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                                | WindowInsets.Type.ime());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
            } else {
                // API 29 does not support typed insets. Keep the system bars/keyboard usable.
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        root.requestApplyInsets();
    }

    private boolean supportsGame() {
        try {
            PackageInfo provider = WebView.getCurrentWebViewPackage();
            if (provider == null || provider.versionName == null) return false;
            int major = Integer.parseInt(provider.versionName.split("\\.", 2)[0]);
            // Canvas roundRect, structuredClone and module/top-level-await support.
            return major >= 99;
        } catch (RuntimeException missingProvider) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private void openGame() {
        destroyGame();
        if (!supportsGame()) {
            showError(R.string.webview_required);
            return;
        }
        root.removeAllViews();
        try {
            WebView webView = new WebView(this);
            game = webView;
            webView.setBackgroundColor(BACKGROUND);
            WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setAllowFileAccessFromFileURLs(false);
            settings.setAllowUniversalAccessFromFileURLs(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setBlockNetworkLoads(true);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);
            settings.setSupportMultipleWindows(false);
            settings.setMediaPlaybackRequiresUserGesture(true);
            settings.setGeolocationEnabled(false);
            settings.setTextZoom(Math.max(1, Math.round(getResources().getConfiguration().fontScale * 100)));

            WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                    .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                    .build();
            webView.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return !AssetUrlPolicy.allows(request.getUrl().toString());
                }

                @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    if (!"GET".equals(request.getMethod())
                            || !AssetUrlPolicy.allows(request.getUrl().toString())) return blocked(403, "Blocked");
                    WebResourceResponse response = assets.shouldInterceptRequest(request.getUrl());
                    if (response == null) return blocked(404, "Missing bundled asset");
                    Map<String, String> headers = new HashMap<>();
                    if (response.getResponseHeaders() != null) headers.putAll(response.getResponseHeaders());
                    // Never serve a previous APK's HTTP cache after an update.
                    headers.put("Cache-Control", "no-store");
                    if ("text/html".equals(response.getMimeType()) || request.getUrl().getPath().endsWith(".html")) {
                        headers.put("Content-Security-Policy", "default-src 'self'; script-src 'self'; "
                                + "style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; "
                                + "connect-src 'none'; object-src 'none'; base-uri 'none'; "
                                + "frame-ancestors 'none'; form-action 'none'");
                    }
                    response.setResponseHeaders(headers);
                    return response;
                }

                @Override public void onPageFinished(WebView view, String url) {
                    // A page can finish its asynchronous storage startup after the Activity paused.
                    if (view == game && !foreground) dispatch("slimewar:native-pause");
                }

                @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (request.isForMainFrame() && view == game) showError(R.string.load_failed);
                }

                @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
                    if (request.isForMainFrame() && view == game) showError(R.string.load_failed);
                }

                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    if (view == game) showError(R.string.renderer_failed);
                    return true;
                }
            });
            webView.setWebChromeClient(new WebChromeClient() {
                @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
                @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                    callback.invoke(origin, false, false);
                }
            });
            root.addView(webView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            webView.loadUrl(AssetUrlPolicy.HOME);
            if (!foreground) webView.onPause();
        } catch (RuntimeException unavailableWebView) {
            showError(R.string.load_failed);
        }
    }

    private static WebResourceResponse blocked(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason,
                Collections.singletonMap("Cache-Control", "no-store"),
                new ByteArrayInputStream(reason.getBytes(StandardCharsets.UTF_8)));
    }

    private void dispatch(String event) {
        if (game != null) game.evaluateJavascript(
                // The event can arrive before top-level-await storage startup finishes.
                // Retain pause in the document until the game installs its listener.
                ("slimewar:native-pause".equals(event) ? "window.__slimewarNativePaused=true;" : "")
                        + "window.dispatchEvent(new Event('" + event + "'));", null);
    }

    private void returnToMenu() {
        if (game == null) {
            finish();
            return;
        }
        // The game owns confirmation, pause and checkpoint behavior. No privileged JS bridge.
        dispatch("slimewar:native-back");
    }

    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation") // API 29–32 fallback; API 33+ registers OnBackInvokedCallback in onCreate.
    @Override public void onBackPressed() {
        returnToMenu();
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        if (game != null) game.onResume();
        // Combat remains paused until the player explicitly resumes it in the game.
    }

    @Override protected void onPause() {
        foreground = false;
        dispatch("slimewar:native-pause");
        if (game != null) game.onPause();
        super.onPause();
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (game != null) game.getSettings().setTextZoom(Math.max(1, Math.round(configuration.fontScale * 100)));
        root.requestApplyInsets();
    }

    private void showError(int message) {
        destroyGame();
        root.removeAllViews();
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        int padding = Math.round(24 * getResources().getDisplayMetrics().density);
        content.setPadding(padding, padding, padding, padding);
        TextView text = new TextView(this);
        text.setText(message);
        text.setTextColor(Color.WHITE);
        text.setTextSize(18);
        text.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        content.addView(text, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setMinHeight(Math.round(48 * getResources().getDisplayMetrics().density));
        retry.setOnClickListener(view -> openGame());
        content.addView(retry);
        root.addView(content, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void destroyGame() {
        if (game == null) return;
        WebView previous = game;
        game = null;
        root.removeView(previous);
        previous.stopLoading();
        previous.destroy();
    }

    @Override protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        destroyGame();
        super.onDestroy();
    }
}
