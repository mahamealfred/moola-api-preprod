let databaseInstance = null;

/**
 * Initialize and store database instance
 * @param {Object} dbInstance - Database instance from shared config
 */
export const initializeDatabase = (dbInstance) => {
  databaseInstance = dbInstance;
};

/**
 * Get the initialized database instance
 * @returns {Object} - Database instance
 * @throws {Error} - If database hasn't been initialized
 */
export const getDatabase = () => {
  if (!databaseInstance) {
    throw new Error('Database not initialized. Ensure server.js has initialized the shared config.');
  }
  return databaseInstance;
};

/**
 * Check if database is initialized
 * @returns {Boolean}
 */
export const isDatabaseInitialized = () => {
  return databaseInstance !== null;
};

export default {
  initializeDatabase,
  getDatabase,
  isDatabaseInitialized,
};
