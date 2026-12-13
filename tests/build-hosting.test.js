import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildHosting } from '../build-hosting.js';

async function createProject(t) {
    const projectDir = await mkdtemp(join(tmpdir(), 'ham-hosting-test-'));
    t.after(() => rm(projectDir, { recursive: true, force: true }));
    const sourceDir = fileURLToPath(new URL('../', import.meta.url));
    await Promise.all([
        cp(join(sourceDir, 'index.html'), join(projectDir, 'index.html')),
        cp(join(sourceDir, 'scripts'), join(projectDir, 'scripts'), { recursive: true }),
        cp(join(sourceDir, 'styles'), join(projectDir, 'styles'), { recursive: true }),
        mkdir(join(projectDir, 'config')),
    ]);
    await writeFile(
        join(projectDir, 'config/firebase-config.js'),
        "export default { projectId: 'test-project' };\n"
    );
    return projectDir;
}

test('Hosting build includes browser assets but excludes local and backend files, including stale output', async t => {
    const projectDir = await createProject(t);
    await mkdir(join(projectDir, 'functions'));
    await mkdir(join(projectDir, 'dist'));
    await Promise.all([
        writeFile(join(projectDir, '.env'), 'PRIVATE_KEY=not-a-real-key'),
        writeFile(join(projectDir, 'config/config.local.json'), '{"developerToken":"old-token"}'),
        writeFile(join(projectDir, 'functions/index.js'), 'backend code'),
        writeFile(join(projectDir, 'scripts/dummy-comparison-data.js'), 'dummy data'),
        writeFile(join(projectDir, 'dist/stale-file.txt'), 'previous build'),
    ]);

    await buildHosting(projectDir);

    const outputDir = join(projectDir, 'dist');
    assert.equal(
        await readFile(join(outputDir, 'index.html'), 'utf8'),
        await readFile(join(projectDir, 'index.html'), 'utf8')
    );
    assert.equal(
        await readFile(join(outputDir, 'scripts/app.js'), 'utf8'),
        await readFile(join(projectDir, 'scripts/app.js'), 'utf8')
    );
    assert.equal(
        await readFile(join(outputDir, 'styles/styles.css'), 'utf8'),
        await readFile(join(projectDir, 'styles/styles.css'), 'utf8')
    );
    assert.match(await readFile(join(outputDir, 'config/firebase-config.js'), 'utf8'), /test-project/);
    assert.deepEqual((await readdir(outputDir)).sort(), ['config', 'index.html', 'scripts', 'styles']);
    assert.deepEqual(await readdir(join(outputDir, 'config')), ['firebase-config.js']);
    assert.ok(!(await readdir(join(outputDir, 'scripts'))).includes('dummy-comparison-data.js'));
});

test('Hosting build fails explicitly when the local Firebase configuration is missing', async t => {
    const projectDir = await createProject(t);
    await rm(join(projectDir, 'config/firebase-config.js'));

    await assert.rejects(buildHosting(projectDir), {
        code: 'ENOENT',
    });
});
