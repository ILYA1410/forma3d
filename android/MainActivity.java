package com.foxrend.forma3d;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.opengl.GLSurfaceView;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Config;
import com.google.ar.core.Session;
import com.google.ar.core.exceptions.CameraNotAvailableException;
import com.google.ar.core.exceptions.UnavailableDeviceNotCompatibleException;
import com.google.ar.core.exceptions.UnavailableUserDeclinedInstallationException;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/editor/index.html";
    private static final int OPEN_FILE = 10, SAVE_FILE = 11, CAMERA_PERMISSION = 12;
    private final AtomicBoolean framePosted = new AtomicBoolean();
    private FrameLayout root;
    private WebView editor;
    private GLSurfaceView cameraView;
    private CameraRenderer cameraRenderer;
    private EditorFiles files;
    private ValueCallback<Uri[]> openFile;
    private Session cameraSession;
    private int cameraId;
    private boolean resumed, rendering, installing, announcingCamera;
    private boolean askingCameraPermission;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(32, 34, 38));
        getWindow().setNavigationBarColor(Color.rgb(32, 34, 38));
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(32, 34, 38));
        cameraView = new GLSurfaceView(this);
        cameraView.setEGLContextClientVersion(2);
        cameraView.setPreserveEGLContextOnPause(true);
        cameraRenderer = new CameraRenderer(this);
        cameraView.setRenderer(cameraRenderer);
        cameraView.setVisibility(View.GONE);
        root.addView(cameraView, fill());

        files = new EditorFiles(this);
        editor = new WebView(this);
        editor.setBackgroundColor(Color.TRANSPARENT);
        WebSettings settings = editor.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUseWideViewPort(true);
        editor.addJavascriptInterface(new Bridge(), "FormaAndroid");
        editor.setWebViewClient(new LocalPages());
        editor.setWebChromeClient(new FileChooser());
        root.addView(editor, fill());
        setContentView(root);

        // Web debugging is enabled only by the explicit developer build flag.
        if (getResources().getIdentifier("debug_web", "bool", getPackageName()) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        editor.loadUrl(HOME);
    }

    private FrameLayout.LayoutParams fill() {
        return new FrameLayout.LayoutParams(-1, -1);
    }

    private final class LocalPages extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if (!local(uri) || path == null || !path.matches("/editor/(index\\.html|forma-icon-\\d+\\.png|manifest\\.webmanifest|assets/[A-Za-z0-9_.-]+)")
                    || !"GET".equals(request.getMethod())) return missing();
            try {
                String mime = mimeFor(path);
                return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                    getAssets().open(path.substring(1)));
            } catch (IOException error) {
                return missing();
            }
        }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (local(uri) && "/editor/index.html".equals(uri.getPath())) return false;
            if (request.isForMainFrame() && request.hasGesture() && "https".equals(uri.getScheme()) && !local(uri)) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                catch (ActivityNotFoundException unavailable) {
                    Toast.makeText(MainActivity.this, "Ссылка недоступна", Toast.LENGTH_SHORT).show();
                }
            }
            return true;
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && uri.getPort() == -1;
    }

    private static String mimeFor(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    private final class FileChooser extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (openFile != null) openFile.onReceiveValue(null);
            openFile = callback;
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            picker.addCategory(Intent.CATEGORY_OPENABLE);
            String types = String.join(" ", params.getAcceptTypes());
            picker.setType(types.contains("image/") ? "image/*" : "*/*");
            try { startActivityForResult(picker, OPEN_FILE); }
            catch (ActivityNotFoundException unavailable) {
                openFile = null;
                callback.onReceiveValue(null);
            }
            return true;
        }

        @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
            if (message.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.ERROR) {
                Log.w("FormaEditor", message.message());
            }
            return true;
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OPEN_FILE && openFile != null) {
            ValueCallback<Uri[]> callback = openFile;
            openFile = null;
            Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
            callback.onReceiveValue(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
        } else if (request == SAVE_FILE) {
            files.writeChosenFile(result == RESULT_OK && data != null ? data.getData() : null);
        }
    }

    void chooseDestination(String name, String type) {
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        picker.addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType(type);
        picker.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(picker, SAVE_FILE);
    }

    private final class Bridge {
        @JavascriptInterface public void openCamera(int id) {
            runOnUiThread(() -> {
                if (cameraId != 0) {
                    send("closed", id + "," + JSONObject.quote("Камера уже открыта."));
                    return;
                }
                cameraId = id;
                announcingCamera = true;
                if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
                    MainActivity.this.closeCamera("На устройстве нет доступной камеры.");
                } else if (ArCoreApk.getInstance().checkAvailability(MainActivity.this).isUnsupported()) {
                    MainActivity.this.closeCamera("На этом устройстве дополненная реальность ARCore недоступна.");
                } else if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    askingCameraPermission = true;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION);
                } else {
                    resumeCamera();
                }
            });
        }
        @JavascriptInterface public void closeCamera(int id) {
            runOnUiThread(() -> { if (id == cameraId) MainActivity.this.closeCamera(null); });
        }
        @JavascriptInterface public void setAnchor(int id, int key, float x, float y, float z) {
            if (Float.isFinite(x) && Float.isFinite(y) && Float.isFinite(z)) {
                runOnUiThread(() -> {
                    if (rendering && id == cameraId) cameraView.queueEvent(() -> cameraRenderer.createAnchor(id, key, x, y, z));
                });
            }
        }
        @JavascriptInterface public void clearAnchor(int id, int key) {
            runOnUiThread(() -> {
                if (rendering && id == cameraId) cameraView.queueEvent(() -> cameraRenderer.clearAnchor(id, key));
            });
        }
        @JavascriptInterface public boolean beginExport(int id, long size) { return files.begin(id, size); }
        @JavascriptInterface public boolean appendExport(int id, String part) { return files.append(id, part); }
        @JavascriptInterface public void finishExport(int id, String name, String mime) {
            runOnUiThread(() -> files.choose(id, name, mime));
        }
        @JavascriptInterface public void cancelExport(int id) { files.cancel(id); }
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != CAMERA_PERMISSION) return;
        askingCameraPermission = false;
        if (results.length != 0 && results[0] == PackageManager.PERMISSION_GRANTED) resumeCamera();
        else closeCamera("Разрешите приложению доступ к камере в настройках Android.");
    }

    private void resumeCamera() {
        if (!resumed || rendering || cameraId == 0 || askingCameraPermission) return;
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            closeCamera("Разрешите приложению доступ к камере в настройках Android.");
            return;
        }
        try {
            if (cameraSession == null) {
                if (ArCoreApk.getInstance().requestInstall(this, !installing) == ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                    installing = true;
                    return;
                }
                cameraSession = new Session(this);
                Config config = cameraSession.getConfig();
                config.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL);
                config.setFocusMode(Config.FocusMode.AUTO);
                cameraSession.configure(config);
                cameraRenderer.attach(cameraSession, cameraId);
            }
            cameraSession.resume();
            rendering = true;
            cameraView.setVisibility(View.VISIBLE);
            cameraView.onResume();
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (announcingCamera) {
                announcingCamera = false;
                send("ready", String.valueOf(cameraId));
            }
        } catch (UnavailableDeviceNotCompatibleException error) {
            closeCamera("На этом устройстве дополненная реальность ARCore недоступна.");
        } catch (UnavailableUserDeclinedInstallationException error) {
            closeCamera("Для AR нужны Сервисы Google Play для AR.");
        } catch (CameraNotAvailableException error) {
            closeCamera("Камера недоступна. Закройте приложения, которые могут использовать её.");
        } catch (Exception error) {
            Log.w("FormaAR", "Unable to open ARCore session", error);
            closeCamera("Проверьте, что на устройстве установлены и обновлены Сервисы Google Play для AR.");
        }
    }

    private void pauseCamera() {
        if (!rendering) return;
        rendering = false;
        cameraView.onPause();
        if (cameraSession != null) cameraSession.pause();
        send("frame", cameraId + ",null");
    }

    private void closeCamera(String problem) {
        if (cameraId == 0) return;
        int id = cameraId;
        pauseCamera();
        cameraId = 0;
        installing = announcingCamera = false;
        cameraRenderer.attach(null, 0);
        if (cameraSession != null) {
            cameraSession.close();
            cameraSession = null;
        }
        cameraView.setVisibility(View.GONE);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        send("closed", id + "," + (problem == null ? "null" : JSONObject.quote(problem)));
    }

    @SuppressWarnings("deprecation") int displayRotation() {
        return getWindowManager().getDefaultDisplay().getRotation();
    }

    void publishFrame(int id, String json) {
        if (!framePosted.compareAndSet(false, true)) return;
        runOnUiThread(() -> {
            if (rendering && id == cameraId && editor != null) {
                editor.evaluateJavascript(callback("frame", id + "," + json), result -> framePosted.set(false));
            } else framePosted.set(false);
        });
    }

    void cameraFailed(int id, String message) {
        runOnUiThread(() -> { if (id == cameraId) closeCamera(message); });
    }

    void exportFinished(int id, String result) {
        runOnUiThread(() -> send("exportFinished", id + "," + JSONObject.quote(result)));
    }

    private String callback(String method, String args) {
        return "window.FormaNativeCallbacks?." + method + "(" + args + ")";
    }

    private void send(String method, String arguments) {
        if (editor != null && !isDestroyed()) editor.evaluateJavascript(callback(method, arguments), null);
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (editor != null) editor.onResume();
        resumeCamera();
    }

    @Override protected void onPause() {
        resumed = false;
        pauseCamera();
        if (editor != null) editor.onPause();
        super.onPause();
    }

    @Override public void onBackPressed() {
        if (cameraId != 0) {
            closeCamera(null);
            return;
        }
        editor.evaluateJavascript("window.FormaNativeCallbacks?.backAction?.()", result -> {
            if (isFinishing() || "\"handled\"".equals(result)) return;
            if ("\"exit\"".equals(result)) finish();
            else new android.app.AlertDialog.Builder(this).setTitle("Закрыть «Форма 3D»?")
                .setMessage("Сохраните проект, если хотите продолжить работу позже.")
                .setNegativeButton("Остаться", null).setPositiveButton("Закрыть", (dialog, which) -> finish()).show();
        });
    }

    @Override protected void onDestroy() {
        closeCamera(null);
        files.close();
        if (openFile != null) openFile.onReceiveValue(null);
        root.removeAllViews();
        editor.destroy();
        editor = null;
        super.onDestroy();
    }
}
