# ham

Personal Apple Music playlist browser.

## Running locally

1. Provide `config/firebase-config.js`, exporting the existing Firebase project's
   web app configuration as the default export. This file is currently ignored by
   git; its values are available in the Firebase console under Project settings.
2. Run `npm start` and open the local address printed by the server.
3. Sign into Firebase with the permitted Google account, then authorize Apple Music.

The browser requests a developer token from the deployed
`getAppleMusicDeveloperToken` callable Firebase function in `europe-west6`.
No local Apple private key, environment file, or token-generation command is needed.

## Firebase Hosting

Hosting deploys only the generated `dist/` directory, never the repository root.
`build-hosting.js` copies an explicit list of required HTML, JavaScript, CSS, and
`config/firebase-config.js` files. Add new browser assets to that list when needed.
Backend code, local tokens, environment files, tests, AI skills, and dummy data are
not included. Each build removes the previous output so stale files are not deployed.
Generated output is ignored by git.

The Firebase web configuration is intentionally included in the browser files.
Its standard Firebase identifiers and API key are public configuration, not signing
credentials. The source configuration remains local and ignored by git.

### Test the Hosting build locally

With the Firebase CLI installed, run:

```sh
npm run build:hosting
firebase emulators:start --only hosting
```

Open the local URL printed by the emulator (normally `http://localhost:5000`).
This serves the Hosting build while Authentication, Firestore, and the callable
function still use the existing live Firebase project. If you use `127.0.0.1`
instead of `localhost`, that hostname may need its own authorized-domain entry.

### Publish

1. Confirm that `.firebaserc` selects the same Firebase project as the local
   browser configuration. Sign into the CLI with `firebase login` if needed.
2. In Firebase Authentication settings, check that the Hosting hostname is listed
   under Authorized domains. Add the exact hostname if it is missing.
3. Confirm that Firestore Security Rules restrict access to your intended user.
   The token function's UID allowlist protects token issuance, not Firestore access.
4. Deploy Hosting only:

   ```sh
   firebase deploy --only hosting
   ```

The predeploy hook automatically rebuilds `dist/`. There is no need to run
`firebase init hosting` or redeploy Functions. Hosting provides HTTPS on the site
URLs shown after deployment, normally `https://PROJECT_ID.web.app` and
`https://PROJECT_ID.firebaseapp.com`. Browser assets revalidate their cache on load
so frontend changes are not held by a long-lived asset cache. The landing page itself is public; access checks protect the backend resources rather than hiding the site.

For a temporary preview instead of publishing live, use
`firebase hosting:channel:deploy first-hosting --expires 1d`. Preview sites still
use the live backend; check their hostname in Authentication's authorized domains
before testing sign-in.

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
for missing configuration parameters during deployment and saves them in `functions/.env.<project-id>`. Keep private-key material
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

If the developer-token service rejects a Google account with
`functions/permission-denied`, the app automatically signs out of Firebase.
The landing page explains the rejection, shows the rejected email address, and
keeps the sign-in button available without reloading. Sign in again to choose a
permitted Google account. Other startup failures do not sign you out. If automatic sign-out fails, the landing status reports that failure instead of claiming the session was cleared.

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
