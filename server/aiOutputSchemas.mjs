// JSON contracts for Codex's outputSchema. Teaching/answer validation remains
// independent: a well-formed response is not proof that its content is correct.
const text = { type: 'string' }
const integer = { type: 'integer' }
const list = (items) => ({ type: 'array', items })
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] })
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const strings = list(text)

const halfPoint = { type: 'number', minimum: 0, multipleOf: 0.5 }
export const EXAM_WRITING_ESTIMATE_SCHEMA = object({ exercises: list(object({
  itemId: text, exercise: text, maxPoints: halfPoint,
  criteria: list(object({ nameFr: text, nameZh: text, maxPoints: halfPoint, points: halfPoint, reasonZh: text })),
  adviceZh: text,
})) })
// The one result after an oral with the live examiner (server/oralScoring.mjs): the mark, the structure of what the
// candidate said, and what was heard in the recording (`speech`, null when no recording came with the request).
export const ORAL_REVIEW_SCHEMA = object({
  exercises: EXAM_WRITING_ESTIMATE_SCHEMA.properties.exercises,
  summaryZh: text,
  structure: object({ position: { type: 'boolean' }, positionFr: text,
    arguments: list(object({ summaryZh: text, evidenceFr: text, hasExample: { type: 'boolean' } })),
    conclusion: { type: 'boolean' }, connecteurs: strings, adviceZh: text }),
  speech: nullable(object({ wordsPerMinute: nullable({ type: 'number' }),
    pauses: object({ count: nullable(integer), longestSeconds: nullable({ type: 'number' }), fillers: strings }),
    pronunciation: list(object({ word: text, heard: text, expected: text, noteZh: text })), suggestionsZh: strings })),
})
export const EXAM_ORAL_FEEDBACK_SCHEMA = object({
  coverage: object({ coveredZh: strings, missingZh: strings }), structureZh: text,
  improvements: { ...list(object({ adviceZh: text, exampleFr: text })), minItems: 3, maxItems: 5 },
})
