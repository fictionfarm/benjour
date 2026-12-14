/** Official aliases only; an unavailable explicit choice is never replaced by another family. */
export function resolveDeepSeekModel(models: readonly string[], requested?: string): string | undefined
/** The name with the version it is served by (the official table, see deepseekModels.mjs). */
export function deepSeekModelLabel(id: string): string
