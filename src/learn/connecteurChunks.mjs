import beginner from '../../content/writing/connecteurs-a1a2.json' with { type: 'json' }
import advanced from '../../content/writing/connecteurs.json' with { type: 'json' }
import { connecteurChunks, hintLeaksAnswer } from './chunks.mjs'
const all = connecteurChunks([beginner, advanced])
export const CONNECTEUR_CHUNKS = all.filter((chunk) => !hintLeaksAnswer(chunk))
