package com.mytasks.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * Google Play in-app updates (Play edition only).
 * check(): asks Play whether a newer version is waiting for this install.
 * update(): opens Play's full-screen "update" screen (immediate update), or Play's
 * app page if that screen isn't allowed.
 * Works only for an app installed from Google Play, and only sees versions on a
 * track the signed-in Play account can get (e.g. a testing track she joined).
 */
@CapacitorPlugin(name = "PlayUpdate")
public class PlayUpdatePlugin extends Plugin {
    private AppUpdateManager manager;

    private AppUpdateManager mgr() {
        if (manager == null) manager = AppUpdateManagerFactory.create(getContext());
        return manager;
    }

    @PluginMethod
    public void check(PluginCall call) {
        mgr().getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                JSObject r = new JSObject();
                r.put("available", info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE);
                r.put("inProgress", info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS);
                r.put("availableVersionCode", info.availableVersionCode());
                r.put("immediateAllowed", info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE));
                call.resolve(r);
            })
            .addOnFailureListener(e -> call.reject(String.valueOf(e.getMessage())));
    }

    @PluginMethod
    public void update(PluginCall call) {
        mgr().getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                boolean ready = info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                    || (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE
                        && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE));
                if (!ready || getActivity() == null) {
                    openStore(call);
                    return;
                }
                mgr().startUpdateFlow(info, getActivity(), AppUpdateOptions.defaultOptions(AppUpdateType.IMMEDIATE))
                    .addOnSuccessListener(code -> {
                        JSObject r = new JSObject();
                        r.put("resultCode", code);
                        call.resolve(r);
                    })
                    .addOnFailureListener(e -> openStore(call));
            })
            .addOnFailureListener(e -> openStore(call));
    }

    @PluginMethod
    public void openStore(PluginCall call) {
        String pkg = getContext().getPackageName();
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
        } catch (ActivityNotFoundException e) {
            Intent web = new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + pkg));
            web.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(web);
        }
        JSObject r = new JSObject();
        r.put("openedStore", true);
        call.resolve(r);
    }
}
