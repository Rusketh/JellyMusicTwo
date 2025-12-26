const { Database } = require("./database.js");

const Genres = require("./genres.js");

const Artists = require("./artists.js");

const Albums = require("./albums.js");

const Tracks = require("./tracks.js");

/******************************************************************************************
 * Sync All
 */

const Sync = async function()
{
    //Grab time stamp from SQL to avoid TimeZone conflicts.
	const start = Database.prepare("SELECT datetime('now', '-1 minute') AS start").get().start;

	await Genres.Sync();
	await Artists.Sync();
	await Albums.Sync();
	await Tracks.Sync();

	Genres.Clean(start);
	Artists.Clean(start);
	Albums.Clean(start);
	Tracks.Clean(start);
};

/******************************************************************************************
 * Exports
 */

module.exports = {
    Sync
};