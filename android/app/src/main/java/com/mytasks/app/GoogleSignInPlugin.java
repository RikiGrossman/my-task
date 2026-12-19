package com.mytasks.app;

import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * "Sign in with Google" for the app. Google does not allow its sign-in page inside a WebView,
 * so the app asks Android's account picker (Credential Manager) for a Google ID token and the
 * page hands it to Firebase Auth (signInWithCredential).
 *
 * signIn({ webClientId }) resolves { idToken, email }; it rejects with "cancelled" (the user
 * closed the picker), "no_account" (no Google account on the phone) or "failed".
 */
@CapacitorPlugin(name = "GoogleSignIn")
public class GoogleSignInPlugin extends Plugin {

    @PluginMethod
    public void signIn(final PluginCall call) {
        final String webClientId = call.getString("webClientId");
        if (webClientId == null || webClientId.isEmpty()) {
            call.reject("no_client_id");
            return;
        }

        GetGoogleIdOption option = new GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false) // all the phone's Google accounts, not only ones used before
                .setServerClientId(webClientId)       // the Web client of the Firebase project
                .setAutoSelectEnabled(false)
                .build();
        GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();

        CredentialManager manager = CredentialManager.create(getActivity());
        manager.getCredentialAsync(
                getActivity(),
                request,
                new CancellationSignal(),
                ContextCompat.getMainExecutor(getContext()),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse result) {
                        Credential credential = result.getCredential();
                        if (credential instanceof CustomCredential
                                && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                            try {
                                GoogleIdTokenCredential google =
                                        GoogleIdTokenCredential.createFrom(((CustomCredential) credential).getData());
                                JSObject out = new JSObject();
                                out.put("idToken", google.getIdToken());
                                out.put("email", google.getId());
                                call.resolve(out);
                            } catch (Exception e) {
                                call.reject("failed");
                            }
                        } else {
                            call.reject("failed");
                        }
                    }

                    @Override
                    public void onError(GetCredentialException e) {
                        if (e instanceof GetCredentialCancellationException) call.reject("cancelled");
                        else if (e instanceof NoCredentialException) call.reject("no_account");
                        else call.reject("failed");
                    }
                });
    }
}
