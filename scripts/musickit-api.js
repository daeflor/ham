export class DeveloperTokenExpiredError extends Error {
    constructor() {
        super('Your Apple Music session has expired. Refresh the app to reconnect.');
        this.name = 'DeveloperTokenExpiredError';
    }
}

function assertDeveloperTokenValid(expiresAt) {
    if (Date.now() >= expiresAt * 1000) {
        throw new DeveloperTokenExpiredError();
    }
}

function getDataArray(apiResponse) {
    return apiResponse?.data?.data ?? [];
}

function getNextUrl(apiResponse) {
    return apiResponse?.data?.next ?? null;
}

export async function fetchLibraryPlaylists(musicKit, expiresAt) {
    assertDeveloperTokenValid(expiresAt);
    const response = await musicKit.api.music('v1/me/library/playlists?limit=100');
    return getDataArray(response);
}

export async function fetchPlaylistTracks(musicKit, playlistId, expiresAt) {
    const safePlaylistId = encodeURIComponent(playlistId);
    let allTracks = [];
    let nextUrl = `v1/me/library/playlists/${safePlaylistId}/tracks?limit=100`;

    while (nextUrl) {
        assertDeveloperTokenValid(expiresAt);
        const response = await musicKit.api.music(nextUrl);
        const tracks = getDataArray(response);
        allTracks = allTracks.concat(tracks);

        nextUrl = getNextUrl(response);
    }

    return allTracks;
}
