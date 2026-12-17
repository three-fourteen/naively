import { afterEach, describe, expect, it, vi } from 'vitest'
import { summarize, summarizeStreaming } from './summarize.js'
import { downloadProgressEvent } from '../test-utils.js'

afterEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (window as any).Summarizer
})

function installFakeSummarizer(overrides: Record<string, unknown> = {}) {
  const destroy = vi.fn()
  const summarizeFn = vi.fn(async (_text: string) => 'the summary')
  const create = vi.fn(async () => ({
    summarize: summarizeFn,
    destroy,
    ...overrides,
  }))

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(window as any).Summarizer = {
    availability: async () => 'available',
    create,
  }

  return { destroy, summarizeFn, create }
}

describe('summarize', () => {
  it('rejects empty/whitespace-only text without touching the API', async () => {
    const result = await summarize('   ')

    expect(result).toEqual({
      ok: false,
      error: { code: 'SUMMARIZE_FAILED', message: 'Text must not be empty.' },
    })
  })

  it('errors when the Summarizer API is not present', async () => {
    const result = await summarize('some article text')

    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/not supported/i)
  })

  it('errors when availability() throws', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).Summarizer = {
      availability: async () => {
        throw new Error('boom')
      },
    }

    const result = await summarize('some article text')

    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/failed to check/i)
  })

  it('errors when availability is "unavailable"', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).Summarizer = { availability: async () => 'unavailable' }

    const result = await summarize('some article text')

    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/unavailable/i)
  })

  it('errors when create() throws', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).Summarizer = {
      availability: async () => 'available',
      create: async () => {
        throw new Error('model create failed')
      },
    }

    const result = await summarize('some article text')

    expect(result).toEqual({
      ok: false,
      error: { code: 'SUMMARIZE_FAILED', message: 'model create failed' },
    })
  })

  it('returns the summary and destroys the instance on success', async () => {
    const { destroy, summarizeFn } = installFakeSummarizer()

    const result = await summarize('some article text')

    expect(result).toEqual({ ok: true, data: 'the summary' })
    expect(summarizeFn).toHaveBeenCalledWith('some article text', undefined)
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('forwards call-time context and destroys the instance even when summarize() throws', async () => {
    const destroy = vi.fn()
    const summarizeFn = vi.fn(async () => {
      throw new Error('inference failed')
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).Summarizer = {
      availability: async () => 'available',
      create: async () => ({ summarize: summarizeFn, destroy }),
    }

    const result = await summarize('some article text', undefined, { context: 'extra context' })

    expect(result).toEqual({
      ok: false,
      error: { code: 'SUMMARIZE_FAILED', message: 'inference failed' },
    })
    expect(summarizeFn).toHaveBeenCalledWith('some article text', { context: 'extra context' })
    expect(destroy).toHaveBeenCalledOnce()
  })
})

describe('summarizeStreaming', () => {
  it('rejects empty text without touching the API', async () => {
    const result = await summarizeStreaming('')

    expect(result).toEqual({
      ok: false,
      error: { code: 'SUMMARIZE_FAILED', message: 'Text must not be empty.' },
    })
  })

  it('propagates the underlying availability error', async () => {
    const result = await summarizeStreaming('some text')

    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/not supported/i)
  })

  it('streams chunks and destroys the instance once the stream finishes', async () => {
    const destroy = vi.fn()
    const chunks = ['hel', 'lo']
    const fakeStream = new ReadableStream<string>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk)
        controller.close()
      },
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).Summarizer = {
      availability: async () => 'available',
      create: async () => ({
        summarizeStreaming: () => fakeStream,
        destroy,
      }),
    }

    const result = await summarizeStreaming('some text')
    expect(result.ok).toBe(true)

    const received: string[] = []
    for await (const chunk of result.stream as unknown as AsyncIterable<string>) {
      received.push(chunk)
    }

    expect(received).toEqual(chunks)
    await vi.waitFor(() => expect(destroy).toHaveBeenCalledOnce())
  })
})

describe('summary type', () => {
  it("passes 'tldr' through to Chrome", async () => {
    const { create } = installFakeSummarizer()

    await summarize('some article text', { type: 'tldr' })

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ type: 'tldr' }))
  })

  it("converts the deprecated 'tl;dr' alias to 'tldr'", async () => {
    const { create } = installFakeSummarizer()

    await summarize('some article text', { type: 'tl;dr' })

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ type: 'tldr' }))
  })
})

describe('signal and download progress', () => {
  it('returns ABORTED without touching the API when the signal is already aborted', async () => {
    const { create } = installFakeSummarizer()
    const controller = new AbortController()
    controller.abort()

    const result = await summarize('some article text', { signal: controller.signal })

    expect(result).toEqual({
      ok: false,
      error: { code: 'ABORTED', message: 'The operation was aborted.' },
    })
    expect(create).not.toHaveBeenCalled()
  })

  it('forwards the signal to create() and summarize()', async () => {
    const { create, summarizeFn } = installFakeSummarizer()
    const { signal } = new AbortController()

    await summarize('some article text', { signal }, { context: 'ctx' })

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ signal }))
    expect(summarizeFn).toHaveBeenCalledWith('some article text', { context: 'ctx', signal })
  })

  it('returns ABORTED and destroys the instance when the call is aborted mid-flight', async () => {
    const controller = new AbortController()
    const { destroy } = installFakeSummarizer({
      summarize: async () => {
        controller.abort()
        throw new DOMException('Aborted', 'AbortError')
      },
    })

    const result = await summarize('some article text', { signal: controller.signal })

    expect(result.error?.code).toBe('ABORTED')
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('returns ABORTED when create() rejects with an AbortError', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).Summarizer = {
      availability: async () => 'downloadable',
      create: async () => {
        throw new DOMException('Aborted', 'AbortError')
      },
    }

    const result = await summarize('some article text')

    expect(result.error?.code).toBe('ABORTED')
  })

  it('reports download progress through onDownloadProgress', async () => {
    const progress: number[] = []
    const destroy = vi.fn()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).Summarizer = {
      availability: async () => 'downloadable',
      create: async (opts: { monitor?: (m: EventTarget) => void }) => {
        const monitor = new EventTarget()
        opts.monitor?.(monitor)
        for (const loaded of [0, 0.5, 1]) {
          monitor.dispatchEvent(downloadProgressEvent(loaded))
        }
        return { summarize: async () => 'the summary', destroy }
      },
    }

    const result = await summarize('some article text', {
      onDownloadProgress: (p) => progress.push(p),
    })

    expect(result.ok).toBe(true)
    expect(progress).toEqual([0, 0.5, 1])
  })

  it('does not pass signal or monitor to create() when unused', async () => {
    const { create } = installFakeSummarizer()

    await summarize('some article text')

    const createOptions = (create.mock.calls[0] as unknown[])[0]
    expect(createOptions).not.toHaveProperty('signal')
    expect(createOptions).not.toHaveProperty('monitor')
  })

  it('forwards the signal to summarizeStreaming()', async () => {
    const summarizeStreamingFn = vi.fn(
      () =>
        new ReadableStream<string>({
          start(controller) {
            controller.close()
          },
        }),
    )
    installFakeSummarizer({ summarizeStreaming: summarizeStreamingFn })
    const { signal } = new AbortController()

    const result = await summarizeStreaming('some text', { signal })

    expect(result.ok).toBe(true)
    expect(summarizeStreamingFn).toHaveBeenCalledWith('some text', { signal })
  })
})
