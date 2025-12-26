const { Database } = require("./database.js");

const { RequestAll } = require("./api.js");

const Genres = require("./genres.js");

const Artists = require("./artists.js");

//Enshure albums Table is created for Foreign Keys.
require("./albums.js");

/******************************************************************************************
 * Create Tables
 */

Database.exec(
    `
        CREATE TABLE IF NOT EXISTS tracks (
                track_id VARCHAR(32) PRIMARY KEY,
                track_name VARCHAR(156),
                track_artists TEXT,
                album_id VARCHAR(32),
                updated DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS index_tracks_updated ON tracks(updated);
    ` //FOREIGN KEY (album_id) REFERENCES albums(album_id) ON DELETE CASCADE
);

/******************************************************************************************
 * DB Cleanup
 */

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS cleanup_track_albums
		AFTER DELETE ON albums
		BEGIN
				DELETE FROM tracks 
				WHERE album_id = OLD.album_id;
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS cleanup_genre_track_links
		AFTER DELETE ON tracks
		BEGIN
				DELETE FROM genre_links 
				WHERE item_id = OLD.track_id 
				AND item_type = 'Track';
		END;
	`
);

Database.exec(
    `
        CREATE TRIGGER IF NOT EXISTS cleanup_artist_track_links
        AFTER DELETE ON tracks
        BEGIN
                DELETE FROM artist_links 
                WHERE item_id = OLD.track_id 
                AND item_type = 'Track';
        END;
    `
);

const Clean = Database.prepare(
    `
        DELETE FROM tracks 
        WHERE updated < ?
    `
);

/******************************************************************************************
 * Search Table
 */

Database.exec(
	`
		CREATE VIRTUAL TABLE IF NOT EXISTS tracks_search USING fts5(
        track_name,
        track_id UNINDEXED
    );
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS tracks_search_on_insert AFTER INSERT ON tracks BEGIN
			INSERT INTO tracks_search(track_name, track_id) VALUES (new.track_name, new.track_id);
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS tracks_search_on_update AFTER UPDATE ON tracks BEGIN
			UPDATE tracks_search SET track_name = new.track_name WHERE track_id = old.track_id;
		END;
	`
);

Database.exec(
	`
		CREATE TRIGGER IF NOT EXISTS tracks_search_on_delete AFTER DELETE ON tracks BEGIN
			DELETE FROM tracks_search WHERE track_id = old.track_id;
		END;
	`
);

const Search = Database.prepare(
	`
		SELECT 
            search.track_name, 
            search.track_id, 
            MAX(search.score) as score,
            track.track_artists,
            track.album_id,
            album.album_logo,
            album.album_background,
            album.album_artists
        FROM (
			SELECT track_name, track_id, 100 as score
			FROM tracks
			WHERE track_name = :query

			UNION ALL
			
			SELECT track_name, track_id, fuzzy_score(:query, track_name) as score
			FROM tracks_search 
			WHERE tracks_search MATCH :query || '*'

			UNION ALL

			SELECT track_name, track_id, fuzzy_score(:query, track_name) as score
			FROM tracks
		) AS search

        JOIN tracks track ON track.track_id = search.track_id
        JOIN albums album ON album.album_id = track.album_id
		WHERE search.score > 50
        GROUP BY search.track_id
		ORDER BY search.score DESC
	`
);

/******************************************************************************************
 * Sync all items from JellFin
 */

const Insert = Database.prepare(
    `
        INSERT INTO tracks(track_id, track_name, track_artists, album_id, updated)
        VALUES(?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(track_id) DO UPDATE SET
                track_name = excluded.track_name,
                track_artists = excluded.track_artists,
                album_id = excluded.album_id,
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
                item.AlbumId || ""
        );

        for(const {Id} of item.ArtistItems)
            Artists.Link(Id, item.Id, "Track");

        for(const {Id} of item.GenreItems)
            Genres.Link(Id, item.Id, "Track");
    }

    Database.exec("COMMIT");
};

const Sync = async() => await RequestAll("/Items", "Audio", {fields: "Genres"}, CONFIG.jellyfin.limit, Update);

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