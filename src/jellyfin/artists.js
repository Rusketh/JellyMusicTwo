const { Database } = require("./database.js");

const { RequestAll } = require("./api.js");

const Genres = require("./genres.js");

/******************************************************************************************
 * Create Tables
 */


Database.exec(
    `
        CREATE TABLE IF NOT EXISTS artists (
                artist_id VARCHAR(32) PRIMARY KEY,
                artist_name VARCHAR(156),
                artist_logo VARCHAR(156),
                artist_background VARCHAR(156),
                updated DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS index_artists_updated ON artists(updated);
    `
);

Database.exec(
    `
        CREATE TABLE IF NOT EXISTS artist_links (
                artist_id VARCHAR(32),
                item_id VARCHAR(32),
                item_type VARCHAR(6),
                updated DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (artist_id, item_id)
        );
    ` //FOREIGN KEY (artist_id) REFERENCES artists(artist_id) ON DELETE CASCADE
);

/******************************************************************************************
 * DB Cleanup
 */

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS cleanup_artist_links
		AFTER DELETE ON artists
		BEGIN
				DELETE FROM artist_links 
				WHERE artist_id = OLD.artist_id;
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS cleanup_genre_artist_links
		AFTER DELETE ON artists
		BEGIN
				DELETE FROM genre_links 
				WHERE item_id = OLD.artist_id 
				AND item_type = 'Artist';
		END;
	`
);

const Clean = Database.prepare(
    `
        DELETE FROM artists 
        WHERE updated < ?
    `
);

/******************************************************************************************
 * Search Table
 */

Database.exec(
	`
		CREATE VIRTUAL TABLE IF NOT EXISTS artists_search USING fts5(
        artist_name,
        artist_id UNINDEXED
    );
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS artists_search_on_insert AFTER INSERT ON artists BEGIN
			INSERT INTO artists_search(artist_name, artist_id) VALUES (new.artist_name, new.artist_id);
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS artists_search_on_update AFTER UPDATE ON artists BEGIN
			UPDATE artists_search SET artist_name = new.artist_name WHERE artist_id = old.artist_id;
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS artists_search_on_delete AFTER DELETE ON artists BEGIN
			DELETE FROM artists_search WHERE artist_id = old.artist_id;
		END;
	`
);/******************************************************************************************
 * Search Function
 */

const Search = Database.prepare(
	`
		SELECT 
            search.artist_name, 
            search.artist_id, 
            MAX(search.score) as score,
            artist.artist_logo,
            artist.artist_background
        FROM (
			SELECT artist_name, artist_id, 100 as score
			FROM artists
			WHERE artist_name = :query

			UNION ALL
			
			SELECT artist_name, artist_id, fuzzy_score(:query, artist_name) as score
			FROM artists_search 
			WHERE artists_search MATCH :query || '*'

			UNION ALL

			SELECT artist_name, artist_id, fuzzy_score(:query, artist_name) as score
			FROM artists
		) AS search

        JOIN artists artist ON artist.artist_id = search.artist_id
		WHERE search.score > 50
        GROUP BY search.artist_id
		ORDER BY search.score DESC
	`
);

/******************************************************************************************
 * Item Relationships
 */

const Link = Database.prepare(
    `
        INSERT INTO artist_links (artist_id, item_id, item_type, updated)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(artist_id, item_id) 
        DO UPDATE SET updated = CURRENT_TIMESTAMP;
    `
);

/******************************************************************************************
 * Sync all items from JellFin
 */

const Insert = Database.prepare(
    `
        INSERT INTO artists(artist_id, artist_name, artist_logo, artist_background, updated)
        VALUES(?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(artist_id) DO UPDATE SET
                artist_name = excluded.artist_name,
                artist_logo = excluded.artist_logo,
                artist_background = excluded.artist_background,
                updated = CURRENT_TIMESTAMP;
    `
);

const Update = function(items) {
    Database.exec("BEGIN");

    for(const item of items)
    {
        Insert.run(
                item.Id,
                item.Name || "",
                item.ImageTags?.Logo || "",
                item.ImageTags?.Primary || ""
        );

        for(const {Id} of item.GenreItems)
                Genres.Link(Id, item.Id, "Artist");
    }

    Database.exec("COMMIT");
};

const Sync = async() => await RequestAll("/Artists", "Artists", {fields: "Genres"}, CONFIG.jellyfin.limit, Update);

/******************************************************************************************
 * Exports
 */

module.exports = {
    Insert: (a, b, c, d) => Insert.run(a, b, c, d),
	Search: (a) => Search.all({query: a}),
    Link: (a, b, c) => Link.run(a, b, c),
    Clean: (a) => Clean.run(a),
    Update,
    Sync
};