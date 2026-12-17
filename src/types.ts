/**
 * Summary type. `'tl;dr'` is a deprecated alias kept for backwards compatibility:
 * Chrome's API spells it `'tldr'`, and `naively` converts the alias before calling it.
 */
export type SummaryType = 'tldr' | 'key-points' | 'teaser' | 'headline' | 'tl;dr'
export type SummaryLength = 'short' | 'medium' | 'long'
export type SummaryFormat = 'plain-text' | 'markdown'

/** Lifecycle options accepted by every API call. */
export interface AiTaskOptions {
  /**
   * Cancels model creation (including a pending download) and the call itself.
   * An aborted call resolves to `{ ok: false, error: { code: 'ABORTED' } }`.
   */
  signal?: AbortSignal
  /**
   * Called while the model downloads, with progress as a fraction from 0 to 1.
   * Not called when the model is already on the device.
   */
  onDownloadProgress?: (progress: number) => void
}

export interface SummarizeOptions extends AiTaskOptions {
  type?: SummaryType
  length?: SummaryLength
  format?: SummaryFormat
  sharedContext?: string
  expectedInputLanguages?: string[]
  expectedContextLanguages?: string[]
  outputLanguage?: string
}

export interface SummarizeCallOptions {
  context?: string
}

export interface SummarizeStreamingResult {
  ok: boolean
  stream?: ReadableStream<string>
  error?: {
    code: string
    message: string
  }
}

export interface SummarizeResult {
  ok: boolean
  data?: string
  error?: {
    code: string
    message: string
  }
}

export interface TranslateOptions extends AiTaskOptions {
  sourceLanguage: string
  targetLanguage: string
}

export interface TranslateResult {
  ok: boolean
  data?: string
  error?: {
    code: string
    message: string
  }
}

export type DetectLanguageOptions = AiTaskOptions

export interface DetectedLanguage {
  detectedLanguage: string
  confidence: number
}

export interface DetectLanguageResult {
  ok: boolean
  data?: DetectedLanguage[]
  error?: {
    code: string
    message: string
  }
}
