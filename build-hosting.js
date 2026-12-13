import { copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const browserFiles = [
    'index.html',
    'config/firebase-config.js',
    'scripts/app-controller.js',
    'scripts/app.js',
    'scripts/clipboard-export.js',
    'scripts/comparison-view.js',
    'scripts/dom-elements.js',
    'scripts/firebase-api.js',
    'scripts/initialization.js',
    'scripts/library.js',
    'scripts/musickit-api.js',
    'scripts/navigation-guard.js',
    'scripts/playlists-view.js',
    'scripts/selected-playlist-view.js',
    'scripts/shell-view.js',
    'scripts/track.js',
    'scripts/tracklist-comparison.js',
    'scripts/utils.js',
    'styles/styles.css',
];

export async function buildHosting(projectDir) {
    const outputDir = join(projectDir, 'dist');
    await rm(outputDir, { recursive: true, force: true });

    for (const file of browserFiles) {
        const destination = join(outputDir, file);
        await mkdir(dirname(destination), { recursive: true });
        await copyFile(join(projectDir, file), destination);
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await buildHosting(fileURLToPath(new URL('./', import.meta.url)));
    console.log('Built Firebase Hosting browser files in dist/');
}
