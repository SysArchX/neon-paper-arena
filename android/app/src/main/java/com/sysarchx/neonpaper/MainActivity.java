package com.sysarchx.neonpaper;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Minimal offline-first WebView shell for Neon Paper.
 *
 * Security choices:
 * - The web game is packaged in the APK assets and loaded from file:///android_asset.
 * - Only the INTERNET permission is declared, for the optional multiplayer.
 * - Cleartext HTTP is disabled at the manifest and network security config levels.
 * - Mixed content is blocked, file/content access from file URLs is disabled and no
 *   JavaScript bridge is exposed to the page.
 * - Main-frame navigation is restricted to the packaged start page.
 *
 * Robustness choices:
 * - Startup failures are shown on screen with a native fallback instead of closing.
 * - A watchdog checks that the game booted and reports console/load errors if not.
 * - The last uncaught Java exception is stored for the next launch diagnostics.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "file:///android_asset/www/index.html";
    private static final int BG_COLOR = 0xFF070A18;
    private static final int TEXT_COLOR = 0xFFEAF2FF;
    private static final int MUTED_COLOR = 0xFFAEBBE0;
    private static final int ACCENT_COLOR = 0xFF38E8FF;
    private static final String CRASH_FILE = "last_crash.txt";
    private static final long BOOT_TIMEOUT_MS = 4500;
    private static final String BOOT_CHECK_JS =
        "(function(){try{return !!(window.__neonPaper && window.__neonPaper.state);}catch(e){return false;}})()";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final List<String> consoleErrors = new ArrayList<>();
    private FrameLayout root;
    private WebView webView;
    private boolean showingFallback = false;
    private boolean bootOk = false;

    private final Runnable bootWatchdog = new Runnable() {
        @Override
        public void run() {
            if (bootOk || webView == null || showingFallback || isFinishing()) return;
            webView.evaluateJavascript(BOOT_CHECK_JS, value -> {
                if (bootOk || webView == null || showingFallback || isFinishing()) return;
                if ("true".equals(value)) {
                    bootOk = true;
                    return;
                }
                handler.post(() -> showFallback("O jogo nao terminou de iniciar.",
                    "Falha ao carregar os arquivos do jogo. Detalhes: " + collectErrors(), true));
            });
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installCrashLogger();

        root = new FrameLayout(this);
        root.setBackgroundColor(BG_COLOR);
        setContentView(root);

        String previousCrash = readCrashFile();
        if (previousCrash != null) {
            showFallback("O aplicativo fechou na abertura anterior.", previousCrash, false);
            return;
        }

        try {
            setupWebView();
        } catch (Throwable t) {
            showFallback("Nao foi possivel iniciar o jogo.",
                "O componente de exibicao (Android System WebView) falhou. "
                    + "Atualize o Android System WebView e o Chrome na Play Store e tente de novo.\n\n"
                    + stackTrace(t), false);
            return;
        }
        enterImmersiveMode();
    }

    private void setupWebView() {
        webView = new WebView(this);
        webView.setBackgroundColor(BG_COLOR);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setKeepScreenOn(true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);          // localStorage for progress and skins
        settings.setAllowFileAccess(true);            // required to load the bundled assets
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setGeolocationEnabled(false);
        settings.setSaveFormData(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message != null && message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    String text = message.message();
                    if (text != null && consoleErrors.size() < 6) {
                        consoleErrors.add(text);
                    }
                }
                return true;
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isAllowedPage(request.getUrl().toString());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !isAllowedPage(url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    handler.post(() -> showFallback("Nao foi possivel carregar o jogo.",
                        "Falha ao abrir a pagina local (" + request.getUrl() + ").", true));
                } else if (consoleErrors.size() < 6) {
                    consoleErrors.add("Falha ao carregar " + request.getUrl());
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // Never ignore certificate errors.
                handler.cancel();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (showingFallback) return;
                handler.removeCallbacks(bootWatchdog);
                handler.postDelayed(bootWatchdog, BOOT_TIMEOUT_MS);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                // The GPU/renderer process died (low memory, driver error). Recreate instead of
                // letting the system kill the whole app.
                if (webView != null && webView == view) {
                    destroyWebView();
                    if (!isFinishing() && root != null) {
                        try {
                            setupWebView();
                            return true;
                        } catch (Throwable t) {
                            showFallback("O jogo parou de renderizar.",
                                "Tente abrir novamente.\n\n" + stackTrace(t), true);
                            return true;
                        }
                    }
                }
                return true;
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.loadUrl(START_URL);
    }

    private static boolean isAllowedPage(String url) {
        if (url == null) return false;
        return url.equals(START_URL)
            || url.startsWith(START_URL + "?")
            || url.startsWith(START_URL + "#");
    }

    // -------------------------------------------------------------------------
    // Diagnostics and native fallback
    // -------------------------------------------------------------------------

    private String collectErrors() {
        if (consoleErrors.isEmpty()) return "nenhum detalhe adicional.";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < consoleErrors.size(); i++) {
            if (i > 0) sb.append(" | ");
            sb.append(consoleErrors.get(i));
        }
        return sb.toString();
    }

    private void showFallback(String title, String body, boolean allowRetry) {
        if (showingFallback) return;
        showingFallback = true;
        handler.removeCallbacks(bootWatchdog);
        destroyWebView();
        if (root == null) return;
        root.removeAllViews();

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(BG_COLOR);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int pad = Math.round(dp(24));
        box.setPadding(pad, pad, pad, pad);

        TextView heading = new TextView(this);
        heading.setText(title);
        heading.setTextColor(ACCENT_COLOR);
        heading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        heading.setTypeface(Typeface.DEFAULT_BOLD);
        heading.setGravity(Gravity.CENTER_HORIZONTAL);
        box.addView(heading);

        TextView details = new TextView(this);
        details.setText(body);
        details.setTextColor(MUTED_COLOR);
        details.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        details.setGravity(Gravity.CENTER_HORIZONTAL);
        details.setTextIsSelectable(true);
        details.setPadding(0, Math.round(dp(12)), 0, Math.round(dp(18)));
        box.addView(details);

        if (allowRetry) {
            Button retry = makeButton("Recarregar");
            retry.setOnClickListener(v -> reloadGame());
            box.addView(retry);
        } else {
            Button open = makeButton("Abrir o jogo");
            open.setOnClickListener(v -> {
                deleteCrashFile();
                reloadGame();
            });
            box.addView(open);
        }

        Button close = makeButton("Fechar");
        close.setOnClickListener(v -> finish());
        box.addView(close);

        scroll.addView(box, new ScrollView.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(scroll, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private Button makeButton(String label) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextColor(Color.parseColor("#07101f"));
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setBackgroundColor(ACCENT_COLOR);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Math.round(dp(8));
        button.setLayoutParams(lp);
        return button;
    }

    private void reloadGame() {
        showingFallback = false;
        bootOk = false;
        consoleErrors.clear();
        if (root != null) root.removeAllViews();
        try {
            setupWebView();
        } catch (Throwable t) {
            showFallback("Nao foi possivel iniciar o jogo.", stackTrace(t), false);
            return;
        }
        enterImmersiveMode();
    }

    private float dp(float value) {
        return value * getResources().getDisplayMetrics().density;
    }

    private String stackTrace(Throwable t) {
        StringWriter sw = new StringWriter();
        t.printStackTrace(new PrintWriter(sw));
        String text = sw.toString();
        return text.length() > 1400 ? text.substring(0, 1400) : text;
    }

    private void installCrashLogger() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                StringWriter sw = new StringWriter();
                error.printStackTrace(new PrintWriter(sw));
                String text = sw.toString();
                if (text.length() > 3000) text = text.substring(0, 3000);
                File file = new File(getFilesDir(), CRASH_FILE);
                try (FileOutputStream out = new FileOutputStream(file)) {
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                }
            } catch (Throwable ignored) {
                // Best effort only.
            }
            if (previous != null) {
                previous.uncaughtException(thread, error);
            } else {
                android.os.Process.killProcess(android.os.Process.myPid());
                System.exit(10);
            }
        });
    }

    private String readCrashFile() {
        try {
            File file = new File(getFilesDir(), CRASH_FILE);
            if (!file.exists()) return null;
            byte[] data = new byte[(int) Math.min(file.length(), 3000)];
            try (java.io.FileInputStream in = new java.io.FileInputStream(file)) {
                int read = 0;
                while (read < data.length) {
                    int n = in.read(data, read, data.length - read);
                    if (n < 0) break;
                    read += n;
                }
            }
            String text = new String(data, StandardCharsets.UTF_8).trim();
            return TextUtils.isEmpty(text) ? null : text;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void deleteCrashFile() {
        try {
            File file = new File(getFilesDir(), CRASH_FILE);
            if (file.exists()) file.delete();
        } catch (Throwable ignored) {
            // Best effort only.
        }
    }

    // -------------------------------------------------------------------------
    // Window / lifecycle
    // -------------------------------------------------------------------------

    private void destroyWebView() {
        handler.removeCallbacks(bootWatchdog);
        if (webView == null) return;
        ViewGroup parent = (ViewGroup) webView.getParent();
        if (parent != null) parent.removeView(webView);
        webView.stopLoading();
        webView.setWebChromeClient(null);
        webView.setWebViewClient(new WebViewClient());
        webView.loadUrl("about:blank");
        webView.destroy();
        webView = null;
    }

    private void enterImmersiveMode() {
        try {
            Window window = getWindow();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                window.setDecorFitsSystemWindows(false);
                WindowInsetsController controller = window.getInsetsController();
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                }
            } else {
                window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                );
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && Build.VERSION.SDK_INT < 35) {
                WindowManager.LayoutParams params = window.getAttributes();
                params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                window.setAttributes(params);
            }
        } catch (Throwable ignored) {
            // Fullscreen is cosmetic; never fail startup because of it.
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enterImmersiveMode();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
            webView.pauseTimers();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.resumeTimers();
            webView.onResume();
        }
    }

    @Override
    public void onBackPressed() {
        if (showingFallback) {
            finish();
            return;
        }
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        // Reuse the game's own Esc key (pause) and lobby Back button. On the menu,
        // leave the app. No user-controlled data is passed to JavaScript.
        String js = "(function(){"
            + "var g=document.getElementById('screen-game');"
            + "if(g&&g.classList.contains('active')){"
            + "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return 'handled';}"
            + "var l=document.getElementById('screen-lobby');"
            + "if(l&&l.classList.contains('active')){"
            + "var b=document.getElementById('btn-lobby-back');"
            + "if(b){b.click();return 'handled';}}"
            + "return 'exit';})()";
        webView.evaluateJavascript(js, value -> {
            if (!"\"handled\"".equals(value) && !isFinishing()) {
                finish();
            }
        });
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(bootWatchdog);
        destroyWebView();
        super.onDestroy();
    }
}
