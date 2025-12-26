const { Database } = require("./database.js");

const { RequestAll } = require("./api.js");

const Genres = require("./genres.js");

const Artists = require("./artists.js");

/******************************************************************************************
 * Create Table
 */

Database.exec(
    `
        CREATE TABLE IF NOT EXISTS albums (
                album_id VARCHAR(32) PRIMARY KEY,
                album_name VARCHAR(156),
                album_artists TEXT,
                album_logo VARCHAR(156),
                album_background VARCHAR(156),
                updated DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS index_albums_updated ON albums(updated);
    `
);

/******************************************************************************************
 * DB Cleanup
 */

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS cleanup_genre_album_links
		AFTER DELETE ON albums
		BEGIN
				DELETE FROM genre_links 
				WHERE item_id = OLD.album_id 
				AND item_type = 'Album';
		END;
	`
);

Database.exec(
    `
        CREATE TRIGGER IF NOT EXISTS cleanup_artist_album_links
        AFTER DELETE ON albums
        BEGIN
                DELETE FROM artist_links 
                WHERE item_id = OLD.album_id 
                AND item_type = 'Album';
        END;
    `
);

const Clean = Database.prepare(
    `
        DELETE FROM albums 
        WHERE updated < ?
    `
);

/******************************************************************************************
 * Search Table
 */

Database.exec(
	`
		CREATE VIRTUAL TABLE IF NOT EXISTS albums_search USING fts5(
        album_name,
        album_id UNINDEXED
    );
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS albums_search_on_insert AFTER INSERT ON albums BEGIN
			INSERT INTO albums_search(album_name, album_id) VALUES (new.album_name, new.album_id);
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS albums_search_on_update AFTER UPDATE ON albums BEGIN
			UPDATE albums_search SET album_name = new.album_name WHERE album_id = old.album_id;
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS albums_search_on_delete AFTER DELETE ON albums BEGIN
			DELETE FROM albums_search WHERE album_id = old.album_id;
		END;
	`
);

const Search = Database.prepare(
	`
		SELECT 
            search.album_name, 
            search.album_id, 
            MAX(search.score) as score,
            album.album_logo,
            album.album_background,
            album.album_artists
        FROM (
			SELECT album_name, album_id, 100 as score
			FROM albums
			WHERE album_name = :query

			UNION ALL
			
			SELECT album_name, album_id, fuzzy_score(:query, album_name) as score
			FROM albums_search 
			WHERE albums_search MATCH :query || '*'

			UNION ALL

			SELECT album_name, album_id, fuzzy_score(:query, album_name) as score
			FROM albums
		) AS search

        JOIN albums album ON album.album_id = search.album_id
		WHERE search.score > 50
        GROUP BY search.album_id
		ORDER BY search.score DESC
	`
);

/******************************************************************************************
 * Sync all items from JellFin
 */

const Insert = Database.prepare(
        `
                INSERT INTO albums(album_id, album_name, album_artists, album_logo, album_background, updated)
                VALUES(?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(album_id) DO UPDATE SET
                        album_name = excluded.album_name,
                        album_artists = excluded.album_artists,
                        album_logo = excluded.album_logo,
                        album_background = excluded.album_background,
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
                item.Artists ? item.Artists.join("||") : "",
                item.ParentLogoImageTag || "",
                item.ImageTags?.Primary || ""
        );

        for(const {Id} of item.AlbumArtists)
            Artists.Link(Id, item.Id, "Album");

        for(const {Id} of item.GenreItems)
            Genres.Link(Id, item.Id, "Album");
    }

    Database.exec("COMMIT");
};

const Sync = async() => await RequestAll("/Items", "MusicAlbum", {fields: "Genres"}, CONFIG.jellyfin.limit, Update);

/******************************************************************************************
 * Exports
 */

module.exports = {
    Insert: (a, b, c, d) => Insert.run(a, b, c, d),
	Search: (a) => Search.all({query: a}),
    Clean: (a) => Clean.run(a),
    Update,
    Sync
};
