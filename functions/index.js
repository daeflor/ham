import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { importPKCS8, SignJWT } from 'jose';

const privateKey = defineSecret('APPLE_MUSIC_PRIVATE_KEY');
const keyId = defineString('APPLE_MUSIC_KEY_ID');
const teamId = defineString('APPLE_MUSIC_TEAM_ID');
const allowedUid = defineString('ALLOWED_FIREBASE_UID');

export const getAppleMusicDeveloperToken = onCall(
    {
        region: 'europe-west6',
        secrets: [privateKey],
        maxInstances: 1,
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                'unauthenticated',
                'You must sign in first.'
            );
        }

        if (request.auth.uid !== allowedUid.value()) {
            const email = request.auth.token.email;
            const user = typeof email === 'string' && email.trim()
                ? `${email} (Firebase UID: ${request.auth.uid})`
                : `Firebase UID: ${request.auth.uid}`;
            throw new HttpsError(
                'permission-denied',
                `Signed-in user ${user} is not allowed to request an Apple Music developer token.`
            );
        }

        const alg = 'ES256';
        const signingKey = await importPKCS8(privateKey.value(), alg);
        const issuedAt = Math.floor(Date.now() / 1000);
        const expiresAt = issuedAt + 60 * 60;

        const developerToken = await new SignJWT({})
            .setProtectedHeader({ alg, kid: keyId.value() })
            .setIssuer(teamId.value())
            .setIssuedAt(issuedAt)
            .setExpirationTime(expiresAt)
            .sign(signingKey);

        return {
            developerToken,
            expiresAt,
        };
    }
);