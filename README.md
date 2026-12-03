# ham

Local Apple Music playlist browser.

## Running locally

1. Provide `config/firebase-config.js`, exporting the existing Firebase project's
   web app configuration as the default export. This file is currently ignored by
   git; its values are available in the Firebase console under Project settings.
2. Run `npm start` and open the local address printed by the server.
3. Sign into Firebase with the permitted Google account, then authorize Apple Music.

The browser requests a developer token from the deployed
`getAppleMusicDeveloperToken` callable Firebase function in `europe-west6`.
No local Apple private key, environment file, or token-generation command is needed.

## Developer token service

The function in `functions/index.js` signs one-hour tokens server-side. It requires:

- The `APPLE_MUSIC_PRIVATE_KEY` secret in Secret Manager.
- The `APPLE_MUSIC_KEY_ID` and `APPLE_MUSIC_TEAM_ID` configuration parameters.
- `ALLOWED_FIREBASE_UID`, identifying the only Firebase user allowed to request tokens.

To install backend dependencies and deploy changes, use Node.js 22 and run:

```sh
npm ci --prefix functions
firebase deploy --only functions:getAppleMusicDeveloperToken
```

Select the same Firebase project used by the browser configuration. The CLI prompts
for missing configuration parameters during deployment. Keep private-key material
in Secret Manager, not in source control. Existing deployed functions do not need
to be redeployed just to run the frontend locally.

## Startup diagnostics

The landing status identifies each startup step: Firebase sign-in, developer-token
retrieval, MusicKit configuration, Apple Music authorization, Apple Music playlist
loading, Firestore tracklist loading, and view preparation.

If startup fails, the status shows the failed step and available error details.
Access-denied errors include guidance for the service involved.
The browser console logs an `InitializationError` with its `step` and original
`cause` for diagnosis. The connect button becomes available again for retrying.

Run the startup regression tests using Node's experimental module mocking:

```sh
node --experimental-test-module-mocks --test tests/initialization.test.js
```

## Apple Music token expiry

The app obtains a one-hour developer token from the Firebase function at startup.
If the token expires while the page is open, the next Apple Music request shows:
"Your Apple Music session has expired. Refresh the app to reconnect."
This also applies to playlist comparisons and transfers that need uncached tracks.
Already cached tracks remain usable; no automatic reload or background renewal occurs.
Refresh the page and reconnect to obtain a new token. Expiry is checked before each
request, including each page of a playlist's tracks.
