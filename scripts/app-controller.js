import {
    fetchAppleMusicDeveloperToken,
    getCurrentFirebaseUser,
    observeFirebaseAuthState,
    signInToFirebase,
    signOutFromFirebase
} from './firebase-api.js';
import { createLibrary } from './library.js';
import { InitializationError, runInitializationStep } from './initialization.js';
import { DeveloperTokenExpiredError } from './musickit-api.js';
import { initializeNavigationGuard } from './navigation-guard.js';
import { compareTracklists } from './tracklist-comparison.js';

const ABANDON_COLLAPSED_COMPARISON_MESSAGE = 'Abandon collapsed comparison rows?';
const DEVELOPER_TOKEN_STEP = 'Fetching an Apple Music developer token';

/**
 * @typedef {ReturnType<typeof import('./shell-view.js').createShellView>} ShellView
 * @typedef {ReturnType<typeof import('./playlists-view.js').createPlaylistsView>} PlaylistsView
 * @typedef {ReturnType<typeof import('./selected-playlist-view.js').createSelectedPlaylistView>} SelectedPlaylistView
 * @typedef {ReturnType<typeof import('./comparison-view.js').createComparisonView>} ComparisonView
 */

/**
 * @param {{
 *   shellView: ShellView,
 *   playlistsView: PlaylistsView,
 *   selectedPlaylistView: SelectedPlaylistView,
 *   comparisonView: ComparisonView
 * }} views
 */
export function createAppController({ shellView, playlistsView, selectedPlaylistView, comparisonView }) {
    let musicKitInstance;
    let developerTokenExpiresAt;
    let library;
    let isInitializing = false;
    let selectedPlaylistId = null;
    let comparisonTracks = null;
    let navigationGuard = null;

    const firebaseSession = {
        userId: '',
        userName: '',
        email: ''
    };

    async function loadMusicKitConfig() {
        const token = await fetchAppleMusicDeveloperToken();

        return {
            developerToken: token.developerToken,
            expiresAt: token.expiresAt,
            app: {
                name: 'HAM',
                build: '0.0.2',
            },
        };
    }

    function runInitStep(label, action, accessDeniedHint) {
        return runInitializationStep(
            label,
            action,
            shellView.setLandingStatus,
            accessDeniedHint
        );
    }

    async function handleInitializeApp() {
        if (isInitializing) {
            return;
        }

        isInitializing = true;
        shellView.setLandingLoadingState(true);
        try {
            await runInitStep('Signing into Google Firebase', ensureFirebaseSignedIn);

            if (!musicKitInstance) {
                const config = await runInitStep(
                    DEVELOPER_TOKEN_STEP,
                    loadMusicKitConfig,
                    'Check that your Google account is permitted to request an Apple Music developer token, then retry.'
                );
                musicKitInstance = await runInitStep('Configuring MusicKit', async () => {
                    await MusicKit.configure({
                        developerToken: config.developerToken,
                        app: config.app,
                    });
                    return MusicKit.getInstance();
                }, 'Check the Apple Music developer-token configuration, then retry.');
                developerTokenExpiresAt = config.expiresAt;
            }
            const musicKit = musicKitInstance;

            await runInitStep('Authorizing your Apple Music account', async () => {
                if (!musicKit.isAuthorized) {
                    await musicKit.authorize();
                }
            }, 'Check Apple Music account authorization and your subscription, then retry.');

            library = createLibrary(musicKit, developerTokenExpiresAt);
            await runInitStep(
                'Loading your Apple Music playlists',
                library.loadPlaylists,
                'Check that this app has permission to read your Apple Music playlists, then retry.'
            );
            await runInitStep(
                'Loading stored tracklists from Firestore',
                library.loadStoredTracklists,
                'Check that your Google account has permission to read the stored tracklists, then retry.'
            );
            await runInitStep('Preparing the playlist view', () => {
                playlistsView.renderPlaylists(library.getPlaylists(), handlePlaylistSelected);
                playlistsView.setPlaylistCount(library.getPlaylistTransferCounts());
                watchFirebaseSessionChanges();
            });

            shellView.setLandingStatus('');
            shellView.hideLandingShell();
            shellView.showAppShell();
        } catch (error) {
            console.error('App initialization failed', error);
            let message = error instanceof Error ? error.message : 'Unable to initialize the app. Please try again.';
            if (
                error instanceof InitializationError &&
                error.step === DEVELOPER_TOKEN_STEP &&
                typeof error.cause === 'object' && error.cause !== null &&
                'code' in error.cause &&
                error.cause.code === 'functions/permission-denied'
            ) {
                const account = firebaseSession.email ? `Google account ${firebaseSession.email}` : 'This Google account';
                const explanation = `${account} is not permitted to access this app.`;
                try {
                    await signOutFromFirebase();
                    firebaseSession.userId = '';
                    firebaseSession.userName = '';
                    firebaseSession.email = '';
                    message = `${explanation} You have been signed out. Sign in with a different Google account.`;
                } catch (signOutError) {
                    console.error('Failed to sign out of Firebase after access was denied', signOutError);
                    const detail = signOutError instanceof Error ? signOutError.message : 'Unable to sign out of Google Firebase.';
                    message = `${explanation} Automatic sign-out failed: ${detail} Please try signing in again.`;
                }
            }
            shellView.setLandingStatus(message);
        } finally {
            isInitializing = false;
            shellView.setLandingLoadingState(false);
        }
    }

    async function ensureFirebaseSignedIn() {
        const cachedUser = await getCurrentFirebaseUser();
        const user = cachedUser ?? (await signInToFirebase()).user;
        firebaseSession.userId = user?.uid ?? '';
        firebaseSession.userName = user?.email?.split('@')[0] ?? '';
        firebaseSession.email = user?.email ?? '';
        shellView.renderFirebaseSignedIn(firebaseSession.userName);
    }

    async function handleFirebaseSignOut() {
        try {
            await signOutFromFirebase();
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unable to sign out of Google Firebase.';
            shellView.setStatus(message);
            console.error('Failed to sign out of Firebase', error);
        }
    }

    // Watches for unexpected changes to the Firebase session (e.g., user signs out in another tab) and reloads the app if the user has changed or signed out
    function watchFirebaseSessionChanges() {
        observeFirebaseAuthState(
            (user) => {
                if (!user || user.uid !== firebaseSession.userId) {
                    reloadAppAfterFirebaseSessionChanged();
                }
            },
            (error) => {
                const message = error instanceof Error ? error.message : 'Unable to verify Google Firebase sign-in.';
                shellView.setStatus(message);
                console.error('Failed to observe Firebase sign-in state', error);
            }
        );
    }

    function reloadAppAfterFirebaseSessionChanged() {
        window.location.reload();
    }

    function handlePlaylistSelected(playlist) {
        if (!confirmAbandonCollapsedComparisonIfNeeded()) {
            return false;
        }

        selectedPlaylistId = playlist.id;
        shellView.setStatus('');
        selectedPlaylistView.clearSelectedAction();
        selectedPlaylistView.showSelectedPlaylist({
            name: playlist.name,
            isTransferred: playlist.isTransferred
        });
        selectedPlaylistView.clearTracks();
        selectedPlaylistView.hideTracks();
        comparisonTracks = null;
        comparisonView.clearComparison();
        comparisonView.hideComparison();
        updateNavigationGuard();
        return true;
    }

    async function handleAppleTracksRequested() {
        comparisonView.hideComparison();
        selectedPlaylistView.showTracksLoading('apple-tracks');

        try {
            const tracks = await library.getLiveAppleMusicTracks(selectedPlaylistId);
            selectedPlaylistView.renderTracks(tracks);
        } catch (error) {
            console.error('Failed to load tracks', error);
            const message = error instanceof DeveloperTokenExpiredError
                ? error.message
                : 'Failed to load tracks for this playlist.';
            selectedPlaylistView.showTracksError(message);
        }
    }

    async function handleYoutubeTracksRequested() {
        comparisonView.hideComparison();
        selectedPlaylistView.showTracksLoading('youtube-tracks');

        try {
            const youtubeTracks = await library.getStoredYoutubeMusicTracks(selectedPlaylistId);

            if (!youtubeTracks) {
                selectedPlaylistView.showTracksError(`No YouTube Music equivalent playlist found.`);
                return;
            }

            selectedPlaylistView.renderTracks(youtubeTracks);
        } catch (error) {
            console.error('Failed to load YouTube Music tracks from Firebase', error);
            selectedPlaylistView.showTracksError('Failed to load the YouTube Music equivalent for this playlist.');
        }
    }

    async function handleYoutubeComparisonRequested() {
        selectedPlaylistView.showYoutubeComparisonSelected();

        if (!comparisonTracks) {
            comparisonView.showLoading();

            try {
                const [appleTracks, youtubeTracks] = await Promise.all([
                    library.getLiveAppleMusicTracks(selectedPlaylistId),
                    library.getStoredYoutubeMusicTracks(selectedPlaylistId)
                ]);

                if (!youtubeTracks) {
                    comparisonView.showError('No YouTube Music equivalent playlist found.');
                    return;
                }

                comparisonTracks = {
                    youtubeTracks,
                    appleTracks
                };
            } catch (error) {
                console.error('Failed to compare tracklists', error);
                const message = error instanceof DeveloperTokenExpiredError
                    ? error.message
                    : 'Failed to compare the Apple Music and YouTube Music tracklists.';
                comparisonView.showError(message);
                return;
            }
        }

        renderCurrentComparison();
    }

    function renderCurrentComparison() {
        if (!comparisonTracks) {
            return;
        }

        const comparison = compareTracklists(
            comparisonTracks.youtubeTracks,
            comparisonTracks.appleTracks,
            comparisonView.getComparisonOptions()
        );

        comparisonView.renderComparison({
            removedTracks: comparison.removedTracks,
            addedTracks: comparison.addedTracks,
            matchedTrackCount: comparison.matchedTracks.length
        });
        updateNavigationGuard();
    }

    function confirmAbandonCollapsedComparisonIfNeeded() {
        if (!comparisonView.hasCollapsedRows()) {
            return true;
        }

        return window.confirm(ABANDON_COLLAPSED_COMPARISON_MESSAGE);
    }

    function updateNavigationGuard() {
        navigationGuard?.update();
    }

    async function transferPlaylist() {
        // Keep track of the playlist ID being transferred in case the user selects a different playlist while the transfer is in progress
        const transferringPlaylistId = selectedPlaylistId;

        try {
            selectedPlaylistView.setTransferInProgress(true);
            await library.storeAppleMusicTracks(transferringPlaylistId);
            playlistsView.setPlaylistTransferred(transferringPlaylistId, true);
            playlistsView.setPlaylistCount(library.getPlaylistTransferCounts());
            if (selectedPlaylistId === transferringPlaylistId) {
                selectedPlaylistView.setTransferredState(true);
            }
        } catch (error) {
            console.error('Failed to save Apple Music transfer data', error);
            const message = error instanceof Error ? error.message : 'Unable to save Apple Music transfer data.';
            shellView.setStatus(message);
        } finally {
            selectedPlaylistView.setTransferInProgress(false);
        }
    }

    function bindEvents() {
        shellView.onConnect(handleInitializeApp);
        shellView.onFirebaseSignOut(handleFirebaseSignOut);
        selectedPlaylistView.onAppleTracksRequested(handleAppleTracksRequested);
        selectedPlaylistView.onYoutubeTracksRequested(handleYoutubeTracksRequested);
        selectedPlaylistView.onYoutubeComparisonRequested(handleYoutubeComparisonRequested);
        selectedPlaylistView.onTransferRequested(transferPlaylist);
        comparisonView.onComparisonOptionsChanged(renderCurrentComparison);
        comparisonView.onCollapsedStateChanged(updateNavigationGuard);
        navigationGuard = initializeNavigationGuard({
            shouldBlockNavigation: comparisonView.hasCollapsedRows,
            getMessage: () => ABANDON_COLLAPSED_COMPARISON_MESSAGE
        });
    }

    function start() {
        console.info('MusicKit loaded');
        bindEvents();
    }

    return {
        start
    };
}
