import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { InitializationError, runInitializationStep } from '../scripts/initialization.js';

let state;

function perform(operation, result) {
    state.operations.push(operation);
    if (state.failure === operation) {
        throw state.error;
    }
    return result;
}

mock.module('../scripts/firebase-api.js', {
    namedExports: {
        getCurrentFirebaseUser: async () => perform('firebase-user', state.cachedUser ? state.user : null),
        signInToFirebase: async () => perform('firebase-sign-in', { user: state.user }),
        fetchAppleMusicDeveloperToken: async () => perform('developer-token', {
            developerToken: 'test-token',
            expiresAt: 1234567890
        }),
        retrieveTracklistDataFromFirestore: async () => perform('firestore-tracklist', null),
        observeFirebaseAuthState: () => perform('observe', () => { }),
        signOutFromFirebase: async () => { },
        updateTracklistDataInFirestore: async () => { }
    }
});
mock.module('../scripts/navigation-guard.js', {
    namedExports: {
        initializeNavigationGuard: () => ({ update() { } })
    }
});

const { createAppController } = await import('../scripts/app-controller.js');

function createHarness(t, { failure, error = new Error('403'), cachedUser = true, authorized = false } = {}) {
    state = {
        failure,
        error,
        cachedUser,
        user: { uid: 'test-user', email: 'test@example.invalid' },
        operations: [],
        statuses: [],
        loading: [],
        appShown: false,
        landingHidden: false
    };
    const musicKit = {
        isAuthorized: authorized,
        async authorize() {
            perform('authorize');
            this.isAuthorized = true;
        },
        api: {
            async music() {
                return perform('apple-playlists', {
                    data: { data: [{ id: 'playlist-1', attributes: { name: 'Test playlist' } }] }
                });
            }
        }
    };
    const previousMusicKit = globalThis.MusicKit;
    globalThis.MusicKit = {
        configure: async () => perform('configure'),
        getInstance: () => musicKit
    };
    t.after(() => {
        if (previousMusicKit === undefined) {
            delete globalThis.MusicKit;
        } else {
            globalThis.MusicKit = previousMusicKit;
        }
    });
    const errorLog = t.mock.method(console, 'error', () => { });
    t.mock.method(console, 'info', () => { });
    let connect;

    const controller = createAppController({
        shellView: {
            onConnect(handler) { connect = handler; },
            onFirebaseSignOut() { },
            setLandingStatus(message) { state.statuses.push(message); },
            setLandingLoadingState(loading) { state.loading.push(loading); },
            renderFirebaseSignedIn() { },
            showAppShell() { state.appShown = true; },
            hideLandingShell() { state.landingHidden = true; }
        },
        playlistsView: {
            renderPlaylists(playlists) { state.playlists = perform('render', playlists); },
            setPlaylistCount(counts) { state.counts = perform('counts', counts); }
        },
        selectedPlaylistView: {
            onAppleTracksRequested() { },
            onYoutubeTracksRequested() { },
            onYoutubeComparisonRequested() { },
            onTransferRequested() { }
        },
        comparisonView: {
            onComparisonOptionsChanged() { },
            onCollapsedStateChanged() { },
            hasCollapsedRows() { return false; }
        }
    });
    controller.start();
    return { connect, errorLog };
}

test('initialization steps report progress and return the awaited result', async () => {
    const statuses = [];
    const result = await runInitializationStep(
        'Loading playlists',
        async () => ['playlist'],
        message => statuses.push(message)
    );
    assert.deepEqual(result, ['playlist']);
    assert.deepEqual(statuses, ['Loading playlists\u2026']);
});

test('initialization errors preserve non-Error causes and explain access-denied codes', async () => {
    for (const cause of [
        '403',
        403,
        { status: 403 },
        { statusCode: '403' },
        { code: 'permission-denied' },
        { code: 'functions/permission-denied', message: 'This account is not permitted to use this app.' }
    ]) {
        await assert.rejects(
            runInitializationStep('Fetching a developer token', () => { throw cause; }, () => { }, 'Check the account allowlist.'),
            error => {
                assert.ok(error instanceof InitializationError);
                assert.equal(error.cause, cause);
                assert.equal(error.step, 'Fetching a developer token');
                assert.match(error.message, /Access was denied/);
                assert.match(error.message, /Check the account allowlist/);
                return true;
            }
        );
    }
});

test('initialization errors retain other messages and codes with an explicit fallback', async () => {
    for (const [cause, expected] of [
        [{ message: 'Popup was closed', code: 'auth/popup-closed-by-user' }, /Popup was closed \(auth\/popup-closed-by-user\)/],
        [new Error('500'), /The service returned error 500/],
        [null, /An unexpected error occurred/]
    ]) {
        await assert.rejects(
            runInitializationStep('Signing in', () => { throw cause; }, () => { }),
            error => {
                assert.equal(error.cause, cause);
                assert.match(error.message, expected);
                return true;
            }
        );
    }
});

for (const [operation, label, guidance] of [
    ['firebase-user', 'Signing into Google Firebase', /permission to use the service/],
    ['developer-token', 'Fetching an Apple Music developer token', /Google account is permitted to use this app/],
    ['configure', 'Configuring MusicKit', /developer-token configuration/],
    ['authorize', 'Authorizing your Apple Music account', /authorization and your subscription/],
    ['apple-playlists', 'Loading your Apple Music playlists', /permission to read your Apple Music playlists/],
    ['firestore-tracklist', 'Loading stored tracklists from Firestore', /permission to read the stored tracklists/],
    ['render', 'Preparing the playlist view', /permission to use the service/]
]) {
    test(`startup identifies a failure during ${operation} and restores the connect action`, async t => {
        const cause = new Error('403');
        const { connect, errorLog } = createHarness(t, { failure: operation, error: cause });
        await connect();

        assert.equal(state.operations.at(-1), operation);
        assert.equal(state.statuses.at(-2), `${label}\u2026`);
        assert.match(state.statuses.at(-1), /Initialization failed while/);
        assert.match(state.statuses.at(-1), /Access was denied \(403\)/);
        assert.match(state.statuses.at(-1), guidance);
        assert.deepEqual(state.loading, [true, false]);
        assert.equal(state.appShown, false);
        assert.equal(state.landingHidden, false);
        assert.equal(errorLog.mock.calls.length, 1);
        const loggedError = errorLog.mock.calls[0].arguments[1];
        assert.equal(loggedError.step, label);
        assert.equal(loggedError.cause, cause);
    });
}

test('successful startup loads both services before showing the app', async t => {
    const { connect, errorLog } = createHarness(t, { cachedUser: false });
    await connect();

    assert.deepEqual(state.operations, [
        'firebase-user', 'firebase-sign-in', 'developer-token', 'configure', 'authorize',
        'apple-playlists', 'firestore-tracklist', 'render', 'counts', 'observe'
    ]);
    assert.deepEqual(state.playlists, [{ id: 'playlist-1', name: 'Test playlist', isTransferred: false }]);
    assert.deepEqual(state.counts, { transferredCount: 0, totalCount: 1 });
    assert.equal(state.statuses.at(-1), '');
    assert.deepEqual(state.loading, [true, false]);
    assert.equal(state.appShown, true);
    assert.equal(state.landingHidden, true);
    assert.equal(errorLog.mock.calls.length, 0);
});

test('retry reuses configured and authorized MusicKit after a library-loading failure', async t => {
    const { connect } = createHarness(t, { failure: 'apple-playlists' });
    await connect();
    state.failure = undefined;
    state.operations.length = 0;
    await connect();

    assert.deepEqual(state.operations, [
        'firebase-user', 'apple-playlists', 'firestore-tracklist', 'render', 'counts', 'observe'
    ]);
    assert.deepEqual(state.loading, [true, false, true, false]);
    assert.equal(state.statuses.at(-1), '');
    assert.equal(state.appShown, true);
    assert.equal(state.landingHidden, true);
});
