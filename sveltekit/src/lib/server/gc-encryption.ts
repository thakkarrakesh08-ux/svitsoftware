// Google Classroom Integration - Token Encryption Utilities
// Server-side only: handles encryption/decryption of OAuth tokens

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';

/**
 * Encryption key management for Google OAuth tokens
 * Keys should be stored securely (environment variables, secret manager, etc.)
 * Never hardcode keys in source code
 */

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // GCM recommended IV length
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32; // 256 bits
const SALT_LENGTH = 16;

/**
 * Derive encryption key from master secret and version
 * In production, use a proper KMS or secret manager
 */
function deriveKey(masterSecret: string, version: number): Buffer {
    const versionBuffer = Buffer.alloc(4);
    versionBuffer.writeUInt32BE(version, 0);
    const salt = Buffer.from('gc-token-salt-v1', 'utf8'); // Fixed salt per version
    return scryptSync(masterSecret + versionBuffer.toString('hex'), salt, KEY_LENGTH);
}

/**
 * Get the master encryption secret from environment
 * This should be set in the server environment (not PUBLIC_)
 */
function getMasterSecret(): string {
    const secret = process.env.GC_ENCRYPTION_SECRET;
    if (!secret) {
        throw new Error('GC_ENCRYPTION_SECRET environment variable is not set. Token encryption requires a master secret.');
    }
    if (secret.length < 32) {
        throw new Error('GC_ENCRYPTION_SECRET must be at least 32 characters long');
    }
    return secret;
}

/**
 * Get the current key version
 * Allows for key rotation in the future
 */
function getCurrentKeyVersion(): number {
    return parseInt(process.env.GC_ENCRYPTION_KEY_VERSION ?? '1', 10);
}

/**
 * Encrypt a plaintext token using AES-256-GCM
 * Returns base64 encoded: version(1 byte) + iv(12 bytes) + ciphertext + authTag(16 bytes)
 */
export function encryptToken(plaintext: string): string {
    if (!plaintext) {
        throw new Error('Cannot encrypt empty token');
    }

    const version = getCurrentKeyVersion();
    const masterSecret = getMasterSecret();
    const key = deriveKey(masterSecret, version);
    const iv = randomBytes(IV_LENGTH);
    
    const cipher = createCipheriv(ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([
        cipher.update(plaintext, 'utf8'),
        cipher.final()
    ]);
    const authTag = cipher.getAuthTag();
    
    // Format: version(1 byte) + iv(12 bytes) + ciphertext + authTag(16 bytes)
    const versionByte = Buffer.alloc(1);
    versionByte.writeUInt8(version, 0);
    
    const encrypted = Buffer.concat([versionByte, iv, ciphertext, authTag]);
    return encrypted.toString('base64');
}

/**
 * Decrypt a token encrypted with encryptToken()
 */
export function decryptToken(encryptedB64: string): string {
    if (!encryptedB64) {
        throw new Error('Cannot decrypt empty token');
    }

    const encrypted = Buffer.from(encryptedB64, 'base64');
    
    if (encrypted.length < 1 + IV_LENGTH + AUTH_TAG_LENGTH) {
        throw new Error('Invalid encrypted token format');
    }
    
    const version = encrypted.readUInt8(0);
    const iv = encrypted.subarray(1, 1 + IV_LENGTH);
    const authTag = encrypted.subarray(-AUTH_TAG_LENGTH);
    const ciphertext = encrypted.subarray(1 + IV_LENGTH, -AUTH_TAG_LENGTH);
    
    const masterSecret = getMasterSecret();
    const key = deriveKey(masterSecret, version);
    
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    
    const plaintext = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final()
    ]);
    
    return plaintext.toString('utf8');
}

/**
 * Verify that encryption/decryption is working correctly
 * Used for health checks and testing
 */
export function verifyEncryption(): boolean {
    try {
        const testToken = 'test-token-' + Date.now();
        const encrypted = encryptToken(testToken);
        const decrypted = decryptToken(encrypted);
        return decrypted === testToken;
    } catch {
        return false;
    }
}

/**
 * Get encryption info for debugging (without exposing keys)
 */
export function getEncryptionInfo(): { version: number; algorithm: string; keyLength: number } {
    return {
        version: getCurrentKeyVersion(),
        algorithm: ALGORITHM,
        keyLength: KEY_LENGTH * 8
    };
}
