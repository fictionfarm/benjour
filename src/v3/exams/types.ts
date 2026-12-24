import type { SourceRef } from '../../learn/sourceRef.mjs'
import type { AudioAnalysis, DebateStructure } from '../learn/types'

export type SectionCode = 'co' | 'ce' | 'pe' | 'po'
export const sectionNames: Record<SectionCode, string> = { co: '听力', ce: '阅读', pe: '写作', po: '口语' }
export interface ExamPage { file: string; number: number; image: string | null; examId?: string }
export interface ExamAudio { id: string; file: string; path: string | null; integral: boolean; exercise: string | null; exercises?: string[] }
export interface ExamItem {
  itemId: string; number: string; exercise: string; type: 'choice' | 'matching' | 'boolean' | 'judgement' | 'multi' | 'open' | 'other'
  points: number | null; referenceOnly?: boolean; auto: boolean; options: string[]; requiresJustification?: boolean
}
export interface ExamSection {
  hasPromptText?: boolean; hasRubricText?: boolean; rubricSource?: string | null; rubricSourceTitle?: string | null
  code: SectionCode; pages: ExamPage[]; pagesLocated: boolean; rubricPages: ExamPage[]; practice: boolean; missingAudio?: boolean; note: string | null
  durationMinutes: number | null; audio: ExamAudio[]; total: number; autoCount: number; autoPoints: number
  exercises: { number: string; total: number | null; page: ExamPage | null }[]
  reasons: string[]; scoreVerified: boolean; items: ExamItem[]
}
export interface Exam {
  id: string; title: string; level: string; audience: string; category: 'paper' | 'materials' | 'prep-book'; sourceRef: SourceRef; candidatePages: ExamPage[]; activityRange?: string
  sections: Record<SectionCode, ExamSection>
  /** `sections`: the parts a mock exam of this paper holds (it may be fewer than four); `missing`: the parts left out, and why. */
  mock?: { eligible: boolean; reasons: string[]; durations: MockDurations | null; sections?: SectionCode[]; missing?: { code: SectionCode; reasons: string[] }[] }
}
export interface ExamStart { at: string; activityId: string; sessionId: string; sourceRef: SourceRef; section: SectionCode; timed: boolean; mockId?: string }
export interface ExamResultItem extends ExamItem { placeholder?: boolean; response: string; answer: string | null; reference: string; correct: boolean | null; awarded: number | null; criteria?: (EstimateCriterion & { estimatedPoints: number })[] | null
  /** Whose figure `awarded` is, for a production item: the live examiner's mark after the oral, or the learner's own. */
  gradedBy?: 'examiner' | 'self' }
export type ExamResult = { started: ExamStart; submitted: false; oralExamAt?: string | null; recordings?: string[] } | {
  started: ExamStart; submitted: true; items: ExamResultItem[]; automatic: number; manual: number; score: number; total: number
  complete: boolean; transcriptPages: ExamPage[]; answerPages: ExamPage[]; elapsedSeconds: number; submittedAt: string
  reason?: 'manual' | 'time-up'; recordings?: string[]
  transcripts?: { id: string; exercises: string[]; text: string; label: string }[]
  estimate?: WritingEstimate | null; transcription?: OralTranscript | null; oralFeedback?: OralFeedback | null
  audioAnalysis?: OralAudioAnalysis | null; oralScore?: OralScore | null
}
/** The examiner's mark after a live oral (server/oralScoring.mjs). `rubric`: the paper's own oral rubric, or the level's general items when the paper's rubric has no text. */
export interface OralScore { scoreId: string; provider: 'gemini'; model: string; at: string; /** How many of the recordings the model heard itself. */ heard?: number; exercises: EstimateExercise[]; /** Since 2026-12-14 the same request gives these; older marks have none. */ summaryZh?: string; structure?: DebateStructure; speech?: AudioAnalysis | null; rubric: { kind: 'paper'; examId: string } | { kind: 'level'; level: string } }
/** Before 2026-12-14 the recording was analysed apart from the mark, in `segments` pieces; kept for those records. */
export interface OralAudioAnalysis { analysis: AudioAnalysis; audioSeconds: number; segments: number }
export interface ExamScore { activityId: string; score: number; total: number; complete: boolean; at: string }
export interface ExamHistory { last: ExamScore | null; best: ExamScore | null; active: string | null; changed: boolean; oldCount?: number }
export interface MockDurations { co: number; ce: number; pe: number; po: { preparation: number; exam: number } }
export interface LevelProgress {
  completed: number; /** Papers sat only as a mock of fewer than four parts: not in `completed`, never judged. */ partial?: number; attempts: number; bestTotal: number | null; deficit: number | null; belowMinimum: SectionCode[]; passedAt: string | null
  bestSections: Partial<Record<SectionCode, { score: number; source: 'mock' | 'practice'; activityId: string; at: string }>>
}
export interface MockSummary { mockId: string; total: number; /** 100, or 25 a part for a mock of fewer than four. */ outOf?: number; passed: boolean | null; complete: boolean; allSubmitted: boolean }
export interface ExamCatalogue {
  exams: Exam[]; results: Record<string, Partial<Record<SectionCode, ExamHistory>>>
  mocks?: Record<string, { active: MockSummary | null; last: MockSummary | null }>; levels?: Record<string, LevelProgress>
}
export interface MockState {
  mockId: string; sourceRef: SourceRef; level: string; at: string; durations: MockDurations; serverNow: string
  current: (ExamStart & { phase: 'preparation' | 'exam'; remainingSeconds: number; elapsedSeconds: number; paused: boolean; answers: Record<string, string>; recordings: string[] }) | null
  /** The parts this mock holds, in exam order, and the points they add up to; a server before 0.9.5 sends neither (all four, 100). */
  sectionCodes?: SectionCode[]; outOf?: number
  nextSection: SectionCode | null; submittedSections: SectionCode[]; allSubmitted: boolean; complete: boolean
  sections: Partial<Record<SectionCode, ExamResult>>; scores: Record<SectionCode, number | null>; total: number; passed: boolean | null
  deficit: number | null; belowMinimum: SectionCode[]; pause: { count: number; seconds: number }; elapsedSeconds: number; completedAt: string | null
}

export type ExamAIProvider = 'deepseek' | 'codex' | 'claude' | 'openai' | 'gemini'
export interface EstimateCriterion { nameFr: string; nameZh: string; maxPoints: number; points: number; reasonZh: string }
export interface EstimateExercise { itemId: string; exercise: string; maxPoints: number; criteria: EstimateCriterion[]; adviceZh: string }
export interface ExamAIMetadata { provider: ExamAIProvider; model: string; reasoningEffort: string; cached: boolean; attempts: number; rewritten: boolean; at: string }
export interface WritingEstimate extends ExamAIMetadata { estimateId: string; exercises: EstimateExercise[] }
export interface OralTranscript { text: string; model: string | null; edited: boolean; at: string; source?: 'whisper' | 'manual' | 'live' }
export interface OralFeedback extends ExamAIMetadata {
  transcriptText: string
  feedback: { coverage: { coveredZh: string[]; missingZh: string[] }; structureZh: string; improvements: { adviceZh: string; exampleFr: string }[] }
}
export interface CriterionConfirmation { estimateId: string; criterionPoints: number[] }
