// Official compatibility mapping, verified 2026-09-11:
// https://api-docs.deepseek.com/updates/ (2026-09-10 release)
// The old Flash names route to V4.1 Flash; they must not fall back to Pro.
const compatibleNames = new Map([
  ['deepseek-v4-flash', 'deepseek-flash'],
  ['deepseek-v4-flash-vision-exp', 'deepseek-flash'],
])

/** Shared by the settings display and request routing; does not save preferences. */
export function resolveDeepSeekModel(models, requested) {
  if (requested) {
    if (models.includes(requested)) return requested
    const compatible = compatibleNames.get(requested)
    return compatible && models.includes(compatible) ? compatible : undefined
  }
  return ['deepseek-flash', 'deepseek-chat', 'deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-reasoner']
    .find((name) => models.includes(name)) ?? models[0]
}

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
