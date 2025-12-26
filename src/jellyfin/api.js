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

module.exports = {
    RequestPage,
    RequestAll
};