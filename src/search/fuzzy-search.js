import Fuse from "fuse.js";

/**
 * Create a fuzzy search index from a list of search items.
 * Each item needs at least a title; description and subtitle are optional.
 *
 * @param {Array<{title?: string, description?: string, subtitle?: string, type?: string}>} items
 * @returns {Fuse}
 */
export function createSearchIndex(items) {
	const list = (Array.isArray(items) ? items : []).map((item, index) => ({
		index,
		title: item.title || item.name || "",
		description: item.description || "",
		subtitle: item.subtitle || "",
		type: item.type || "",
		route: item.route || "",
	}));

	return new Fuse(list, {
		keys: ["title", "subtitle", "description", "type"],
		threshold: 0.4,
		includeScore: true,
		minMatchCharLength: 2,
	});
}
