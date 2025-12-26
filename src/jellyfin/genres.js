const { Database } = require("./database.js");

const { RequestAll } = require("./api.js");

/******************************************************************************************
 * Create Tables
 */

Database.exec(
	`
		CREATE TABLE IF NOT EXISTS genres (
				genre_id VARCHAR(32) PRIMARY KEY,
				genre_name VARCHAR(156),
				updated DATETIME DEFAULT CURRENT_TIMESTAMP
		);
		CREATE INDEX IF NOT EXISTS index_genres_updated ON genres(updated);
	`
);

Database.exec(
	`
		CREATE TABLE IF NOT EXISTS genre_links (
				genre_id VARCHAR(32),
				item_id VARCHAR(32),
				item_type VARCHAR(6),
				updated DATETIME DEFAULT CURRENT_TIMESTAMP,
				PRIMARY KEY (genre_id, item_id)
		);
	`
);

/******************************************************************************************
 * DB Cleanup
 */

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS cleanup_genre_links
		AFTER DELETE ON genres
		BEGIN
				DELETE FROM genre_links 
				WHERE genre_id = OLD.genre_id;
		END;
	`
);

const Clean = Database.prepare(
	`
		DELETE FROM genres 
		WHERE updated < ?
	`
);

/******************************************************************************************
 * Search Table
 */

Database.exec(
	`
		CREATE VIRTUAL TABLE IF NOT EXISTS genres_search USING fts5(
        genre_name,
        genre_id UNINDEXED
    );
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS genres_search_on_insert AFTER INSERT ON genres BEGIN
			INSERT INTO genres_search(genre_name, genre_id) VALUES (new.genre_name, new.genre_id);
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS genres_search_on_update AFTER UPDATE ON genres BEGIN
			UPDATE genres_search SET genre_name = new.genre_name WHERE genre_id = old.genre_id;
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS genres_search_on_delete AFTER DELETE ON genres BEGIN
			DELETE FROM genres_search WHERE genre_id = old.genre_id;
		END;
	`
);

/******************************************************************************************
 * Search Function
 */

const Search = Database.prepare(
	`
		SELECT
			genre_name,
			genre_id,
			score
		FROM (
			SELECT genre_name, genre_id, 100 as score
			FROM genres
			WHERE genre_name = :query

			UNION ALL
			
			SELECT genre_name, genre_id, fuzzy_score(:query, genre_name) as score
			FROM genres_search 
			WHERE genres_search MATCH :query || '*'

			UNION ALL

			SELECT genre_name, genre_id, fuzzy_score(:query, genre_name) as score
			FROM genres
		)

		WHERE score > 50
		ORDER BY score DESC
		LIMIT 10
	`
);

/******************************************************************************************
 * Item Relationships
 */

const Link = Database.prepare(
	`
		INSERT INTO genre_links (genre_id, item_id, item_type, updated)
		VALUES (?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(genre_id, item_id) 
		DO UPDATE SET updated = CURRENT_TIMESTAMP;
	`
);

/******************************************************************************************
 * Sync all items from JellFin
 */

const Insert = Database.prepare(
	`
		INSERT INTO genres(genre_id, genre_name, updated)
		VALUES(?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(genre_id) DO UPDATE SET
				genre_name = excluded.genre_name,
				updated = CURRENT_TIMESTAMP;
	`
);

const Update = function(items) {
	Database.exec("BEGIN");
	
	for(const item of items)
	{
		Insert.run(
				item.Id,
				item.Name || ""
		)
	}

	Database.exec("COMMIT");
};

const Sync = async() => await RequestAll("/Items", "MusicGenre", null, CONFIG.jellyfin.limit, Update);

/******************************************************************************************
 * Exports
 */

module.exports = {
	Insert: (a, b) => Insert.run(a, b),
	Link: (a, b, c) => Link.run(a, b, c),
	Search: (a) => Search.all({query: a}),
	Clean: (a) => Clean.run(a),
	Update,
	Sync
};
