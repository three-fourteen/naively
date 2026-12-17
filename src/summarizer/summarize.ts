import type {
  SummarizeOptions,
  SummarizeCallOptions,
  SummarizeResult,
  SummarizeStreamingResult,
  SummaryType,
} from '../types.js'
import {
  ABORTED,
  buildCreateLifecycle,
  destroyModel,
  isAbortError,
  toErrorMessage,
} from '../core/shared.js'

// Chrome's Summarizer API is not yet in standard type definitions.
// We cast to `any` only at the API boundary to keep the rest of the code typed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ChromeSummarizer = any

type Failure = { ok: false; error: { code: string; message: string } }

function errorResult(message: string, code = 'SUMMARIZE_FAILED'): Failure {
  return { ok: false, error: { code, message } }
}

function failureFrom(err: unknown, signal?: AbortSignal): Failure {
  return isAbortError(err, signal)
    ? errorResult('The operation was aborted.', ABORTED)
    : errorResult(toErrorMessage(err))
}

// Chrome's enum value is 'tldr'. Earlier versions of naively documented 'tl;dr',
// which Chrome rejects, so we keep accepting it and convert it here.
function normalizeType(type: SummaryType | undefined) {
  if (type === undefined) return 'key-points'
  return type === 'tl;dr' ? 'tldr' : type
}

function buildCreateOptions(options?: SummarizeOptions) {
  return {
    type: normalizeType(options?.type),
    length: options?.length ?? 'medium',
    format: options?.format ?? 'plain-text',
    ...(options?.sharedContext !== undefined && { sharedContext: options.sharedContext }),
    ...(options?.expectedInputLanguages !== undefined && {
      expectedInputLanguages: options.expectedInputLanguages,
    }),
    ...(options?.expectedContextLanguages !== undefined && {
      expectedContextLanguages: options.expectedContextLanguages,
    }),
    ...(options?.outputLanguage !== undefined && { outputLanguage: options.outputLanguage }),
    ...buildCreateLifecycle(options),
  }
}

function buildCallArgs(options?: SummarizeOptions, callOptions?: SummarizeCallOptions) {
  const args = {
    ...(callOptions?.context !== undefined && { context: callOptions.context }),
    ...(options?.signal !== undefined && { signal: options.signal }),
  }
  return Object.keys(args).length > 0 ? args : undefined
}

async function getSummarizerInstance(
  options?: SummarizeOptions,
): Promise<{ summarizer: ChromeSummarizer } | { error: Failure }> {
  if (options?.signal?.aborted) {
    return { error: failureFrom(undefined, options.signal) }
  }

  if (!('Summarizer' in window)) {
    return { error: errorResult('Summarizer API is not supported in this environment.') }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const SummarizerAPI = (window as any).Summarizer

  let availability: string
  try {
    availability = await SummarizerAPI.availability()
  } catch {
    return { error: errorResult('Failed to check Summarizer availability.') }
  }

  if (availability === 'unavailable') {
    return { error: errorResult('Summarizer API is unavailable.') }
  }

  try {
    const summarizer = await SummarizerAPI.create(buildCreateOptions(options))
    return { summarizer }
  } catch (err) {
    return { error: failureFrom(err, options?.signal) }
  }
}

export async function summarize(
  text: string,
  options?: SummarizeOptions,
  callOptions?: SummarizeCallOptions,
): Promise<SummarizeResult> {
  if (!text.trim()) {
    return errorResult('Text must not be empty.')
  }

  const result = await getSummarizerInstance(options)
  if ('error' in result) return result.error

  const { summarizer } = result
  try {
    const data: string = await summarizer.summarize(text, buildCallArgs(options, callOptions))
    return { ok: true, data }
  } catch (err) {
    return failureFrom(err, options?.signal)
  } finally {
    destroyModel(summarizer)
  }
}

export async function summarizeStreaming(
  text: string,
  options?: SummarizeOptions,
  callOptions?: SummarizeCallOptions,
): Promise<SummarizeStreamingResult> {
  if (!text.trim()) {
    return errorResult('Text must not be empty.')
  }

  const result = await getSummarizerInstance(options)
  if ('error' in result) return result.error

  const { summarizer } = result
  try {
    const stream: ReadableStream<string> = summarizer.summarizeStreaming(
      text,
      buildCallArgs(options, callOptions),
    )
    // Wrap the stream so we can destroy the summarizer when it finishes. If the source
    // errors (e.g. the signal aborts), pipeTo() forwards the error to `readable`, so the
    // consumer still sees it; we only swallow the rejection here to avoid an unhandled one.
    const { readable, writable } = new TransformStream<string, string>()
    stream
      .pipeTo(writable)
      .catch(() => {})
      .finally(() => destroyModel(summarizer))
    return { ok: true, stream: readable }
  } catch (err) {
    destroyModel(summarizer)
    return failureFrom(err, options?.signal)
  }
}
