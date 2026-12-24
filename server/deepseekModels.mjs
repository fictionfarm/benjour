// Which model each name is served by. DeepSeek's /models gives the names only, so the versions are copied from
// the official table, verified 2026-12-14 (the day deepseek-flash moved to V4.1 Flash 1214):
// https://api-docs.deepseek.com/quick_start/pricing and https://api-docs.deepseek.com/updates
// A later update changes what the name serves without changing the name: this table then needs the new version.
const servedBy = new Map([
  ['deepseek-flash', 'V4.1 Flash 1214'],
  ['deepseek-v4-pro', 'V4 Pro 0813'],
])
/** The name with the version it is served by, for a list a person chooses from; a name not in the table stays as it is. */
export const deepSeekModelLabel = (id) => servedBy.has(id) ? `${id} · ${servedBy.get(id)}` : id
