const { Database } = require("./database.js");

/******************************************************************************************
 * Basic Sync Function
 */

const RequestPage = async function(path, type, params, start, limit) {
		const url = new URL(path, CONFIG.jellyfin.local);

		url.searchParams.append("includeItemTypes", type);
		url.searchParams.append("startIndex", start);
		url.searchParams.append("limit", limit);
		url.searchParams.append("recursive", "true");

		if (params)
				for (const key in params)
						url.searchParams.append(key, String(params[key]));

		const response = await fetch(url, {
				method: 'GET',
				headers: {
						Authorization: `MediaBrowser Token="${CONFIG.jellyfin.key}"`,
						'Content-Type': 'application/json',
						'Accept': 'application/json'
				}
		});

		if (!response.ok)
				return [false];

		const result = await response.json();

		return [true, start + result.Items.length, result.TotalRecordCount, result.Items];
};

const RequestAll = async function(path, type, params, limit, callback) {
		let start = 0;
		let stop = limit;
		let page = RequestPage(path, type, params, start, limit);

		while (start < stop) {
				const [success, next, total, items] = await page;

				console.log(`[JellySync]: Updating ${type} (${start} - ${start + limit}) / ${stop}`);

				if (!success)
						break;

				[start, stop] = [next, total];

				if (start < stop)
					page = RequestPage(path, type, params, start, limit);

				await callback(items);
		}
};

/******************************************************************************************
 * Create a Listing of Music Tracks
 */

{
		Database.exec(
				`
						CREATE TABLE IF NOT EXISTS tracks (
								track_id VARCHAR(32) PRIMARY KEY,
								track_name VARCHAR(156),
								track_artists TEXT,
								album_id VARCHAR(32),
								updated DATETIME DEFAULT CURRENT_TIMESTAMP,
								FOREIGN KEY (album_id) REFERENCES albums(album_id) ON DELETE CASCADE
						);
						CREATE INDEX IF NOT EXISTS index_tracks_updated ON tracks(updated);
				`
		);

		const Clean = Database.prepare(
			`
        DELETE FROM tracks 
        WHERE updated < ?
    	`
		);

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
						module.exports.Artists.Link(Id, item.Id, "Track");

					for(const {Id} of item.GenreItems)
						module.exports.Genres.Link(Id, item.Id, "Track");
				}

				Database.exec("COMMIT");
		};

		const Sync = async() => await RequestAll("/Items", "Audio", {fields: "Genres"}, CONFIG.jellyfin.limit, Update);

		module.exports.Tracks = {
				Insert: (a, b, c, d) => Insert.run(a, b, c, d),
				Clean: (a) => Clean.run(a),
				Update,
				Sync
		};
};

/******************************************************************************************
 * Create a Listing of Albums
 */

{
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

	const Clean = Database.prepare(
		`
			DELETE FROM albums 
			WHERE updated < ?
		`
	);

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
				module.exports.Artists.Link(Id, item.Id, "Album");

			for(const {Id} of item.GenreItems)
					module.exports.Genres.Link(Id, item.Id, "Album");
		}

		Database.exec("COMMIT");
	};

	const Sync = async() => await RequestAll("/Items", "MusicAlbum", {fields: "Genres"}, CONFIG.jellyfin.limit, Update);
	
	module.exports.Albums = {
			Insert: (a, b, c, d) => Insert.run(a, b, c, d),
			Clean: (a) => Clean.run(a),
			Update,
			Sync
	};
}

/******************************************************************************************
 * Create a Listing of Artists
 */

{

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

	const Clean = Database.prepare(
		`
			DELETE FROM artists 
			WHERE updated < ?
		`
	);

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

	Database.exec(
			`
					CREATE TABLE IF NOT EXISTS artist_links (
							artist_id VARCHAR(32),
							item_id VARCHAR(32),
							item_type VARCHAR(6),
							updated DATETIME DEFAULT CURRENT_TIMESTAMP,
							PRIMARY KEY (artist_id, item_id),
							FOREIGN KEY (artist_id) REFERENCES artists(artist_id) ON DELETE CASCADE
					);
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

	const Link = Database.prepare(
			`
					INSERT INTO artist_links (artist_id, item_id, item_type, updated)
					VALUES (?, ?, ?, CURRENT_TIMESTAMP)
					ON CONFLICT(artist_id, item_id) 
					DO UPDATE SET updated = CURRENT_TIMESTAMP;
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
					module.exports.Genres.Link(Id, item.Id, "Artist");
		}

		Database.exec("COMMIT");
	};

	const Sync = async() => await RequestAll("/Artists", "Artists", {fields: "Genres"}, CONFIG.jellyfin.limit, Update);
	
	module.exports.Artists = {
			Insert: (a, b, c, d) => Insert.run(a, b, c, d),
			Link: (a, b, c) => Link.run(a, b, c),
			Clean: (a) => Clean.run(a),
			Update,
			Sync
	};

}

/******************************************************************************************
 * Create a Listing of Genres
 */

{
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

	const Clean = Database.prepare(
		`
			DELETE FROM genres 
			WHERE updated < ?
		`
	);

	const Insert = Database.prepare(
			`
					INSERT INTO genres(genre_id, genre_name, updated)
					VALUES(?, ?, CURRENT_TIMESTAMP)
					ON CONFLICT(genre_id) DO UPDATE SET
							genre_name = excluded.genre_name,
							updated = CURRENT_TIMESTAMP;
			`
	);

	Database.exec(
			`
					CREATE TABLE IF NOT EXISTS genre_links (
							genre_id VARCHAR(32),
							item_id VARCHAR(32),
							item_type VARCHAR(6),
							updated DATETIME DEFAULT CURRENT_TIMESTAMP,
							PRIMARY KEY (genre_id, item_id),
							FOREIGN KEY (genre_id) REFERENCES genres(genre_id) ON DELETE CASCADE
					);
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
					CREATE TRIGGER IF NOT EXISTS cleanup_genre_artist_links
					AFTER DELETE ON artists
					BEGIN
							DELETE FROM genre_links 
							WHERE item_id = OLD.artist_id 
							AND item_type = 'Artist';
					END;
			`
	);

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

	const Link = Database.prepare(
			`
					INSERT INTO genre_links (genre_id, item_id, item_type, updated)
					VALUES (?, ?, ?, CURRENT_TIMESTAMP)
					ON CONFLICT(genre_id, item_id) 
					DO UPDATE SET updated = CURRENT_TIMESTAMP;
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
	
	module.exports.Genres = {
			Insert: (a, b) => Insert.run(a, b),
			Link: (a, b, c) => Link.run(a, b, c),
			Clean: (a) => Clean.run(a),
			Update,
			Sync
	};

};

/******************************************************************************************
 * Exports
 */

module.exports.Sync = async function()
{
	const start = new Date().toISOString();

	await module.exports.Genres.Sync();
	await module.exports.Artists.Sync();
	await module.exports.Albums.Sync();
	await module.exports.Tracks.Sync();

	module.exports.Genres.Clean(start);
	module.exports.Artists.Clean(start);
	module.exports.Albums.Clean(start);
	module.exports.Tracks.Clean(start);
};
