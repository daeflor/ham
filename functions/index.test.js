import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpsError } from 'firebase-functions/v2/https';
import { getAppleMusicDeveloperToken } from './index.js';

for (const [description, token, user] of [
    ['with an email', { email: 'other@example.invalid' }, 'other@example.invalid (Firebase UID: other-user)'],
    ['without an email', {}, 'Firebase UID: other-user'],
    ['with a blank email', { email: ' ' }, 'Firebase UID: other-user']
]) {
    test(`developer-token denial identifies the signed-in user ${description}`, async t => {
        const originalAllowedUid = process.env.ALLOWED_FIREBASE_UID;
        process.env.ALLOWED_FIREBASE_UID = 'permitted-user';
        t.after(() => {
            if (originalAllowedUid === undefined) {
                delete process.env.ALLOWED_FIREBASE_UID;
            } else {
                process.env.ALLOWED_FIREBASE_UID = originalAllowedUid;
            }
        });

        await assert.rejects(
            getAppleMusicDeveloperToken.run({
                auth: { uid: 'other-user', token }
            }),
            error => {
                assert.ok(error instanceof HttpsError);
                assert.equal(error.code, 'permission-denied');
                assert.equal(
                    error.message,
                    `Signed-in user ${user} is not allowed to request an Apple Music developer token.`
                );
                assert.ok(!error.message.includes('permitted-user'));
                return true;
            }
        );
    });
}
