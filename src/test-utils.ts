// jsdom's ProgressEvent truncates `loaded` to an integer (old XHR IDL), while Chrome
// reports model download progress as a 0–1 fraction. Build the event by hand instead.
export function downloadProgressEvent(loaded: number): Event {
  return Object.assign(new Event('downloadprogress'), { loaded, total: 1 })
}
