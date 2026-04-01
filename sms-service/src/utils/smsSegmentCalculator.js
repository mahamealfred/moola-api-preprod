// smsSegmentCalculator.js
// Utility to calculate SMS segments and cost

/**
 * Checks if a message contains special (non-GSM-7) characters.
 * @param {string} message
 * @returns {boolean}
 */
function containsSpecialCharacters(message) {
    // GSM-7 basic character set (simplified)
    const gsm7 = /^[A-Za-z0-9 @!"#$%&'()*+,\-./:;<=>?¡¿=\[\]^_`{|}~\n\r]*$/;
    return !gsm7.test(message);
}

/**
 * Calculates the number of SMS segments and total cost.
 * @param {string} message
 * @param {number} recipientsCount
 * @returns {{segments: number, totalCost: number, charsPerSegment: number}}
 */
function calculateSmsCost(message, recipientsCount = 1) {
    const hasSpecial = containsSpecialCharacters(message);
    const charsPerSegment = hasSpecial ? 68 : 160;
    const segments = Math.ceil(message.length / charsPerSegment);
    const totalCost = segments * 15 * recipientsCount;
    return { segments, totalCost, charsPerSegment };
}

export { containsSpecialCharacters, calculateSmsCost };