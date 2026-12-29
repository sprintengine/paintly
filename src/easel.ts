import type { Job, Stage } from './painter'

/** Starts the jobs one after the other, and returns a way to stop them. */
export function work(jobs: Job[], onStage: (stage: Stage) => void, onError: () => void) {
  const worker = new Worker(new URL('./painter.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Stage>) => {
    if (data.done === 1 && data.job === jobs.length - 1) worker.terminate()
    onStage(data)
  }
  worker.onerror = () => {
    worker.terminate()
    onError()
  }
  worker.postMessage(jobs)
  return () => worker.terminate()
}
