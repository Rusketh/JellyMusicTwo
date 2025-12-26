
const fuzzball = require("fuzzball");

/******************************************************************************************
 * Create Database
 */

const { DatabaseSync } = require('node:sqlite');

const Database = new DatabaseSync(`${DATA_DIR}/jellyfin.db`);

/******************************************************************************************
 * Configure Database
 */

Database.exec("PRAGMA journal_mode = WAL;");

Database.exec("PRAGMA synchronous = NORMAL;");

Database.exec("PRAGMA temp_store = MEMORY;");

Database.exec("PRAGMA foreign_keys = ON;");

/******************************************************************************************
 * Add Fuzzball search
 */

Database.function('fuzzy_score', (query, target) => {
    if (!query || !target) return 0;
    return fuzzball.ratio(query, target);
});

/******************************************************************************************
 * Exports
 */

module.exports = { Database };
