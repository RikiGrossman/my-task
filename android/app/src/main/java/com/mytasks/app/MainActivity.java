package com.mytasks.app;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;

public class MainActivity extends BridgeActivity {
    private static String pendingAction = null;

    /** Returns the action a widget button asked for ("voice", "add", "open") once, then forgets it. */
    static String takeAction() {
        String a = pendingAction;
        pendingAction = null;
        return a;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TasksBridgePlugin.class);
        if (!BuildConfig.PLAY_STORE) registerPlugin(AppUpdatePlugin.class);
        else registerPlayUpdate();
        registerPlugin(SpeechRecognizerPlugin.class);
        registerPlugin(GoogleSignInPlugin.class);
        super.onCreate(savedInstanceState);
        readIntent(getIntent());
    }

    /** Play edition only: PlayUpdatePlugin lives in src/play, so it is looked up by name. */
    @SuppressWarnings("unchecked")
    private void registerPlayUpdate() {
        try {
            registerPlugin((Class<? extends Plugin>) Class.forName("com.mytasks.app.PlayUpdatePlugin"));
        } catch (ClassNotFoundException ignored) {
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        readIntent(intent);
        if (getBridge() != null) getBridge().triggerWindowJSEvent("launchaction");
    }

    private void readIntent(Intent intent) {
        if (intent != null && intent.hasExtra("action")) {
            pendingAction = intent.getStringExtra("action");
            intent.removeExtra("action");
        }
    }
}
