import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectLanguage } from './detect.js'
import { downloadProgressEvent } from '../test-utils.js'

afterEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (window as any).LanguageDetector
})

describe('detectLanguage', () => {
  it('rejects empty/whitespace-only text without touching the API', async () => {
    const result = await detectLanguage(' ')

    expect(result).toEqual({
      ok: false,
      error: { code: 'DETECT_FAILED', message: 'Text must not be empty.' },
    })
  })

  it('errors when the LanguageDetector API is not present', async () => {
    const result = await detectLanguage('Bonjour')

    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/not supported/i)
  })

  it('errors when availability() throws', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).LanguageDetector = {
      availability: async () => {
        throw new Error('boom')
      },
    }

    const result = await detectLanguage('Bonjour')

    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/failed to check/i)
  })

  it('errors when availability is "unavailable"', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).LanguageDetector = { availability: async () => 'unavailable' }

    const result = await detectLanguage('Bonjour')

    expect(result.ok).toBe(false)
    expect(result.error?.message).toMatch(/unavailable/i)
  })

  it('errors when create() throws', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).LanguageDetector = {
      availability: async () => 'available',
      create: async () => {
        throw new Error('model create failed')
      },
    }

    const result = await detectLanguage('Bonjour')

    expect(result).toEqual({
      ok: false,
      error: { code: 'DETECT_FAILED', message: 'model create failed' },
    })
  })

  it('returns ranked candidates and destroys the instance on success', async () => {
    const destroy = vi.fn()
    const candidates = [
      { detectedLanguage: 'fr', confidence: 0.998 },
      { detectedLanguage: 'en', confidence: 0.001 },
    ]
    const detect = vi.fn(async (_text: string) => candidates)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).LanguageDetector = {
      availability: async () => 'available',
      create: async () => ({ detect, destroy }),
    }

    const result = await detectLanguage('Bonjour le monde')

    expect(result).toEqual({ ok: true, data: candidates })
    expect(detect).toHaveBeenCalledWith('Bonjour le monde', undefined)
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('destroys the instance even when detect() throws', async () => {
    const destroy = vi.fn()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).LanguageDetector = {
      availability: async () => 'available',
      create: async () => ({
        detect: async () => {
          throw new Error('inference failed')
        },
        destroy,
      }),
    }

    const result = await detectLanguage('Bonjour')

    expect(result).toEqual({
      ok: false,
      error: { code: 'DETECT_FAILED', message: 'inference failed' },
    })
    expect(destroy).toHaveBeenCalledOnce()
  })
})

describe('detectLanguage signal and download progress', () => {
  it('returns ABORTED without touching the API when the signal is already aborted', async () => {
    const availability = vi.fn(async () => 'available')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).LanguageDetector = { availability }
    const controller = new AbortController()
    controller.abort()

    const result = await detectLanguage('Bonjour', { signal: controller.signal })

    expect(result.error?.code).toBe('ABORTED')
    expect(availability).not.toHaveBeenCalled()
  })

  it('calls create() with no options when none are given', async () => {
    const create = vi.fn(async () => ({ detect: async () => [], destroy: vi.fn() }))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).LanguageDetector = { availability: async () => 'available', create }

    await detectLanguage('Bonjour')

    expect(create).toHaveBeenCalledWith(undefined)
  })

  it('forwards signal and monitor, and reports download progress', async () => {
    const progress: number[] = []
    const detect = vi.fn(async () => [{ detectedLanguage: 'fr', confidence: 0.9 }])
    const create = vi.fn(async (opts: { monitor?: (m: EventTarget) => void }) => {
      const monitor = new EventTarget()
      opts.monitor?.(monitor)
      monitor.dispatchEvent(downloadProgressEvent(0.25))
      return { detect, destroy: vi.fn() }
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).LanguageDetector = { availability: async () => 'downloadable', create }
    const { signal } = new AbortController()

    const result = await detectLanguage('Bonjour', {
      signal,
      onDownloadProgress: (p) => progress.push(p),
    })

    expect(result.ok).toBe(true)
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ signal }))
    expect(detect).toHaveBeenCalledWith('Bonjour', { signal })
    expect(progress).toEqual([0.25])
  })
})
