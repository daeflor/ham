# ham

Local Apple Music playlist browser.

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

## Local config

This app intentionally does not keep the MusicKit developer token in tracked source.

1. Create a local `.env` file from `.env.example`.
2. Fill in your Apple Music key id, team id, and private key.
3. Run `npm install`.
4. Run `npm run generate-config`.

That writes `config/config.local.json`, which is ignored by git and loaded by the app at runtime.
