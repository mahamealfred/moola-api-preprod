import crypto from "crypto";

// Constants
const TAG_LENGTH_BIT = 128;
const IV_LENGTH_BYTE = 12;
const SALT_LENGTH_BYTE = 16;
const AES_KEY_SIZE = 256;

// Helper function to generate random bytes
const getRandomByte = (numBytes) => {
    return crypto.randomBytes(numBytes);
};

// Generate AES 256 bits secret key using PBKDF2
const generateSecretKeyFromKey = (key, salt) => {
    return new Promise((resolve, reject) => {
        crypto.pbkdf2(key, salt, 53389, AES_KEY_SIZE / 8, 'sha256', (err, derivedKey) => {
            if (err) {
                reject(err);
            } else {
                resolve(derivedKey);
            }
        });
    });
};

// Encrypt function
const encrypt = async (pText, key) => {
    try {
        // 16 bytes salt
        const salt = getRandomByte(SALT_LENGTH_BYTE);
        // 12 bytes iv
        const iv = getRandomByte(IV_LENGTH_BYTE);

        // Generate secret key from key
        const secretKey = await generateSecretKeyFromKey(key, salt);
        
        // Create cipher
        const cipher = crypto.createCipheriv('aes-256-gcm', secretKey, iv);
        
        // Encrypt the text
        const cipherText = Buffer.concat([
            cipher.update(pText, 'utf8'),
            cipher.final()
        ]);
        
        // Get auth tag (GCM specific)
        const authTag = cipher.getAuthTag();

        // Match Java layout: iv | salt | cipherText | authTag (tag appended at the end,
        // mirroring how javax.crypto's doFinal() appends the tag to the ciphertext)
        const cipherTextWithIvSalt = Buffer.concat([
            iv,
            salt,
            cipherText,
            authTag
        ]);
        
        // Return base64 encoded result
        return cipherTextWithIvSalt.toString('base64');
        
    } catch (error) {
        console.error('Encryption error:', error);
        throw error;
    }
};

// Decrypt function
const decrypt = async (cText, key) => {
    try {
        // Decode from base64
        const decoded = Buffer.from(cText, 'base64');
        
        // Extract IV, Salt, Cipher Text and Auth Tag (tag is the last 16 bytes,
        // matching Java's javax.crypto layout: iv | salt | cipherText | tag)
        let offset = 0;

        const iv = decoded.slice(offset, offset + IV_LENGTH_BYTE);
        offset += IV_LENGTH_BYTE;

        const salt = decoded.slice(offset, offset + SALT_LENGTH_BYTE);
        offset += SALT_LENGTH_BYTE;

        const authTag = decoded.slice(decoded.length - 16); // GCM auth tag is 16 bytes, at the end
        const cipherText = decoded.slice(offset, decoded.length - 16);
        
        // Generate secret key from key
        const secretKey = await generateSecretKeyFromKey(key, salt);
        
        // Create decipher
        const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey, iv);
        decipher.setAuthTag(authTag);
        
        // Decrypt
        const plainText = Buffer.concat([
            decipher.update(cipherText),
            decipher.final()
        ]);
        
        return plainText.toString('utf8');
        
    } catch (error) {
        console.error('Decryption error:', error);
        throw error;
    }
};

// Export functions for use in other modules
export { encrypt, decrypt, getRandomByte, generateSecretKeyFromKey };

export default {
    encrypt,
    decrypt,
    getRandomByte,
    generateSecretKeyFromKey
};