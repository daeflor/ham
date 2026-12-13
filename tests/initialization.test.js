import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { InitializationError, runInitializationStep } from '../scripts/initialization.js';
import { DeveloperTokenExpiredError } from '../scripts/musickit-api.js';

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
        signInToFirebase: async () => {
            const result = perform('firebase-sign-in', { user: state.user });
            state.cachedUser = true;
            return result;
        },
        fetchAppleMusicDeveloperToken: async () => perform('developer-token', {
            developerToken: 'test-token',
            expiresAt: state.expiresAt
        }),
        retrieveTracklistDataFromFirestore: async () => perform('firestore-tracklist', null),
        observeFirebaseAuthState: onChange => {
            state.authChange = onChange;
            return perform('observe', () => { });
        },
        signOutFromFirebase: async () => {
            perform('firebase-sign-out');
            if (state.signOutError) {
                throw state.signOutError;
            }
            state.cachedUser = false;
            state.authChange?.(null);
        },
        updateTracklistDataInFirestore: async () => perform('firestore-update')
    }
});
mock.module('../scripts/navigation-guard.js', {
    namedExports: {
        initializeNavigationGuard: () => ({ update() { } })
    }
});

const { createAppController } = await import('../scripts/app-controller.js');
const { createLibrary } = await import('../scripts/library.js');

function createHarness(t, { failure, error = new Error('403'), cachedUser = true, authorized = false } = {}) {
    state = {
        failure,
        error,
        cachedUser,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        user: { uid: 'test-user', email: 'test@example.invalid' },
        operations: [],
        statuses: [],
        trackErrors: [],
        comparisonErrors: [],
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
            async music(url) {
                const operation = url.includes('/tracks?') ? 'apple-tracks' : 'apple-playlists';
                return perform(operation, {
                    data: { data: [{ id: 'playlist-1', attributes: { name: 'Test playlist' } }] }
                });
            }
        }
    };
    const previousMusicKit = globalThis.MusicKit;
    const previousWindow = globalThis.window;
    globalThis.window = { location: { reload: () => state.operations.push('reload') } };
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
        if (previousWindow === undefined) {
            delete globalThis.window;
        } else {
            globalThis.window = previousWindow;
        }
    });
    const errorLog = t.mock.method(console, 'error', () => { });
    t.mock.method(console, 'info', () => { });
    let connect;
    let signOut;
    let selectPlaylist;
    let requestAppleTracks;
    let requestComparison;
    let transfer;

    const controller = createAppController({
        shellView: {
            onConnect(handler) { connect = handler; },
            onFirebaseSignOut(handler) { signOut = handler; },
            setLandingStatus(message) { state.statuses.push(message); },
            setStatus(message) { state.statuses.push(message); },
            setLandingLoadingState(loading) { state.loading.push(loading); },
            renderFirebaseSignedIn(username) { state.signedIn = username; },
            showAppShell() { state.appShown = true; },
            hideLandingShell() { state.landingHidden = true; }
        },
        playlistsView: {
            renderPlaylists(playlists, handler) {
                state.playlists = perform('render', playlists);
                selectPlaylist = handler;
            },
            setPlaylistCount(counts) { state.counts = perform('counts', counts); }
        },
        selectedPlaylistView: {
            onAppleTracksRequested(handler) { requestAppleTracks = handler; },
            onYoutubeTracksRequested() { },
            onYoutubeComparisonRequested(handler) { requestComparison = handler; },
            onTransferRequested(handler) { transfer = handler; },
            clearSelectedAction() { },
            showSelectedPlaylist() { },
            clearTracks() { },
            hideTracks() { },
            showTracksLoading() { },
            showYoutubeComparisonSelected() { },
            setTransferInProgress() { },
            showTracksError(message) { state.trackErrors.push(message); }
        },
        comparisonView: {
            onComparisonOptionsChanged() { },
            onCollapsedStateChanged() { },
            clearComparison() { },
            hideComparison() { },
            showLoading() { },
            showError(message) { state.comparisonErrors.push(message); },
            hasCollapsedRows() { return false; }
        }
    });
    controller.start();
    return { connect, signOut, errorLog, selectPlaylist: playlist => selectPlaylist(playlist), requestAppleTracks, requestComparison, transfer };
}

for (const cachedUser of [true, false]) {
    test(`developer-token denial signs out a ${cachedUser ? 'cached' : 'new'} account and explains the rejection`, async t => {
        const cause = { code: 'functions/permission-denied', message: 'Account is not permitted.' };
        const { connect, errorLog } = createHarness(t, {
            failure: 'developer-token', error: cause, cachedUser
        });
        await connect();

        assert.deepEqual(state.operations, [
            'firebase-user', ...(!cachedUser ? ['firebase-sign-in'] : []),
            'developer-token', 'firebase-sign-out'
        ]);
        assert.equal(state.cachedUser, false);
        assert.equal(state.appShown, false);
        assert.equal(state.landingHidden, false);
        assert.deepEqual(state.loading, [true, false]);
        assert.match(state.statuses.at(-1), /Google account test@example\.invalid is not permitted/);
        assert.match(state.statuses.at(-1), /You have been signed out\. Sign in with a different Google account/);
        assert.equal(errorLog.mock.calls[0].arguments[1].cause, cause);
    });
}

test('signing in after rejection uses a fresh account and successfully loads the app', async t => {
    const { connect } = createHarness(t, {
        failure: 'developer-token', error: { code: 'functions/permission-denied' }
    });
    await connect();
    state.failure = undefined;
    state.user = { uid: 'allowed-user', email: 'allowed@example.invalid' };
    state.operations.length = 0;

    await connect();

    assert.deepEqual(state.operations, [
        'firebase-user', 'firebase-sign-in', 'developer-token', 'configure', 'authorize',
        'apple-playlists', 'firestore-tracklist', 'render', 'counts', 'observe'
    ]);
    assert.equal(state.signedIn, 'allowed');
    assert.equal(state.statuses.at(-1), '');
    assert.equal(state.appShown, true);
});

test('failed automatic sign-out reports the error and retries without claiming success', async t => {
    const { connect, errorLog } = createHarness(t, {
        failure: 'developer-token', error: { code: 'functions/permission-denied' }
    });
    state.signOutError = new Error('Sign-out failed.');

    await connect();

    assert.equal(state.cachedUser, true);
    assert.match(state.statuses.at(-1), /test@example\.invalid is not permitted/);
    assert.match(state.statuses.at(-1), /Automatic sign-out failed: Sign-out failed/);
    assert.doesNotMatch(state.statuses.at(-1), /You have been signed out/);
    assert.equal(state.loading.at(-1), false);
    assert.equal(errorLog.mock.calls.at(-1).arguments[1], state.signOutError);

    state.signOutError = undefined;
    state.operations.length = 0;
    await connect();
    assert.deepEqual(state.operations, ['firebase-user', 'developer-token', 'firebase-sign-out']);
    assert.equal(state.cachedUser, false);
    assert.match(state.statuses.at(-1), /You have been signed out/);
});

for (const [operation, code] of [
    ['developer-token', 'functions/unavailable'],
    ['authorize', 'functions/permission-denied'],
    ['firestore-tracklist', 'permission-denied']
]) {
    test(`${operation} failure (${code}) preserves the Firebase session`, async t => {
        const { connect } = createHarness(t, { failure: operation, error: { code, message: 'Service failed.' } });
        await connect();

        assert.equal(state.cachedUser, true);
        assert.ok(!state.operations.includes('firebase-sign-out'));
        assert.match(state.statuses.at(-1), /Initialization failed while/);
        assert.equal(state.loading.at(-1), false);
    });
}

test('rejection without an email still explains the account denial and signs out', async t => {
    const { connect } = createHarness(t, {
        failure: 'developer-token', error: { code: 'functions/permission-denied' }
    });
    state.user = { uid: 'test-user' };
    await connect();

    assert.equal(state.cachedUser, false);
    assert.match(state.statuses.at(-1), /This Google account is not permitted/);
    assert.doesNotMatch(state.statuses.at(-1), /undefined|null/);
});

test('sign-out after successful startup reloads through the auth observer', async t => {
    const { connect, signOut } = createHarness(t);
    await connect();
    state.operations.length = 0;

    await signOut();

    assert.deepEqual(state.operations, ['firebase-sign-out', 'reload']);
});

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
        {
            code: 'functions/permission-denied',
            message: 'Signed-in user test@example.invalid (Firebase UID: test-user) is not allowed to request an Apple Music developer token.'
        }
    ]) {
        await assert.rejects(
            runInitializationStep('Fetching a developer token', () => { throw cause; }, () => { }, 'Check the account allowlist.'),
            error => {
                assert.ok(error instanceof InitializationError);
                assert.equal(error.cause, cause);
                assert.equal(error.step, 'Fetching a developer token');
                assert.match(error.message, /Access was denied/);
                assert.match(error.message, /Check the account allowlist/);
                if (cause.message) {
                    assert.ok(error.message.includes(cause.message));
                }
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
    ['developer-token', 'Fetching an Apple Music developer token', /Google account is permitted to request an Apple Music developer token/],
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

for (const [action, messages] of [
    ['requestAppleTracks', () => state.trackErrors],
    ['requestComparison', () => state.comparisonErrors],
    ['transfer', () => state.statuses]
]) {
    test(`${action} explains token expiry without sending an Apple Music request`, async t => {
        t.mock.timers.enable({ apis: ['Date'], now: 0 });
        const harness = createHarness(t);
        await harness.connect();
        harness.selectPlaylist({ id: 'playlist-1' });
        state.operations.length = 0;
        t.mock.timers.setTime(state.expiresAt * 1000);

        await harness[action]();

        assert.match(messages().at(-1), /session has expired\. Refresh the app to reconnect/);
        assert.deepEqual(state.operations, []);
        assert.equal(harness.errorLog.mock.calls.length, 1);
        assert.ok(harness.errorLog.mock.calls[0].arguments[1] instanceof DeveloperTokenExpiredError);
    });
}

test('cached tracks remain usable after expiry but uncached tracks require a refresh', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 3_599_999 });
    const music = t.mock.fn(async () => ({
        data: { data: [{ attributes: { name: 'Test track', durationInMillis: 1000 } }] }
    }));
    const library = createLibrary({ api: { music } }, 3600);
    const tracks = await library.getLiveAppleMusicTracks('cached-playlist');
    assert.equal(tracks[0].title, 'Test track');

    t.mock.timers.setTime(3_600_000);

    assert.equal(await library.getLiveAppleMusicTracks('cached-playlist'), tracks);
    await assert.rejects(library.getLiveAppleMusicTracks('uncached-playlist'), DeveloperTokenExpiredError);
    assert.equal(music.mock.calls.length, 1);
});

test('expiry between track pages stops pagination and does not cache partial results', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 0 });
    const music = t.mock.fn(async () => {
        t.mock.timers.setTime(3_600_000);
        return {
            data: {
                data: [{ attributes: { name: 'First page track', durationInMillis: 1000 } }],
                next: 'v1/me/library/playlists/playlist-1/tracks?offset=100'
            }
        };
    });
    const library = createLibrary({ api: { music } }, 3600);

    await assert.rejects(library.getLiveAppleMusicTracks('playlist-1'), DeveloperTokenExpiredError);
    await assert.rejects(library.getLiveAppleMusicTracks('playlist-1'), DeveloperTokenExpiredError);
    assert.equal(music.mock.calls.length, 1);
});

test('retrying startup after token expiry explains that the app must be refreshed', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 0 });
    const { connect } = createHarness(t, { failure: 'apple-playlists' });
    await connect();
    state.failure = undefined;
    state.operations.length = 0;
    t.mock.timers.setTime(state.expiresAt * 1000);

    await connect();

    assert.deepEqual(state.operations, ['firebase-user']);
    assert.match(state.statuses.at(-1), /session has expired\. Refresh the app to reconnect/);
    assert.equal(state.appShown, false);
});
