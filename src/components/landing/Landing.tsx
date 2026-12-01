import { useRef, useState } from 'react'
import { useDatasetStore } from '../../store/useDatasetStore'
import { Footer } from '../shared/Footer'
import { LandingTopBar } from './LandingTopBar'

const MAX_FILE_BYTES = 100 * 1024 * 1024

export interface LandingProps {
  onFile: (file: File) => void
  onSample?: () => void
  externalError?: string | null
}

export function Landing({ onFile, onSample, externalError = null }: LandingProps) {
  const loadSample = useDatasetStore((s) => s.loadSample)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSample = onSample ?? (() => void loadSample())

  function validateAndEmit(file: File | undefined) {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Please choose a .csv file.')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('File is larger than 100 MB. Please choose a smaller file.')
      return
    }
    setError(null)
    onFile(file)
  }

  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    if (!isDragging) {
      setIsDragging(true)
    }
  }

  function handleDragLeave(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setIsDragging(false)
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setIsDragging(false)
    const dropped = e.dataTransfer.files?.[0]
    validateAndEmit(dropped)
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0]
    validateAndEmit(selected)
    e.target.value = ''
  }

  const featureCards = [
    {
      title: '01. CHECK HEALTH',
      description: 'See missing values, duplicates, and column types.',
      squareClass: 'bg-accent',
    },
    {
      title: '02. FIX ISSUES',
      description: 'Fill gaps and standardize text with a preview first.',
      squareClass: 'bg-surface',
    },
    {
      title: '03. EXPORT',
      description: 'Download a clean CSV and a Python recipe.',
      squareClass: 'bg-ink',
    },
  ]

  return (
    <div className="min-h-screen bg-canvas bg-grid-swiss font-sans text-ink flex flex-col">
      <LandingTopBar onSample={handleSample} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-8 pt-14 pb-8">
        <div className="flex w-full flex-col">
          {/* 2. Hero */}
          <section className="mx-auto flex w-full max-w-[880px] flex-col items-center pt-16 text-center">
            <div className="inline-block -rotate-2">
              <span className="inline-block border-[1.5px] border-ink bg-accent px-3 py-1 font-mono text-[12px] font-bold uppercase leading-tight tracking-wider text-ink shadow-hard">
                RUNS IN YOUR BROWSER
              </span>
            </div>

            <h1 className="mt-6 max-w-[880px] font-sans text-4xl font-black uppercase tracking-tight text-ink sm:text-5xl md:text-[64px] md:leading-[1.08]">
              CLEAN YOUR DATA WITHOUT{' '}
              <span className="inline-block border-2 border-ink bg-accent px-2 py-0.5 align-baseline text-ink shadow-hard">
                UPLOADING
              </span>{' '}
              IT
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-center font-sans text-[18px] leading-[26px] text-muted">
              Check data health, fill missing values, and export a clean CSV.
              Your file stays on your device.
            </p>
          </section>

          {/* 3. Dropzone (mt-24 = 96px) */}
          <section className="mt-24 w-full">
            <div className="mx-auto w-full max-w-[640px] border-[1.5px] border-ink bg-surface p-10 shadow-hard">
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`border-2 border-dashed border-ink p-8 text-center ${
                  isDragging ? 'bg-accent' : 'bg-surface'
                }`}
              >
                <div className="mx-auto mb-5 h-12 w-12 border-2 border-ink bg-accent" />

                <h2 className="mb-2 font-sans text-xl font-black uppercase tracking-wide text-ink">
                  DROP YOUR CSV FILE HERE
                </h2>
                <p className="mb-6 font-mono text-sm text-muted">
                  Processed instantly on your device
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv"
                  onChange={handleInputChange}
                  className="hidden"
                />

                <div className="flex flex-row flex-wrap items-center justify-center gap-4">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="border-[1.5px] border-ink bg-ink px-6 py-3 font-mono text-xs font-bold uppercase tracking-wider text-surface shadow-hard transition-none hover:bg-accent hover:text-ink"
                  >
                    CHOOSE FILE ↗
                  </button>
                  <button
                    type="button"
                    onClick={handleSample}
                    className="border-[1.5px] border-ink bg-surface px-6 py-3 font-mono text-xs font-bold uppercase tracking-wider text-ink shadow-hard transition-none hover:bg-hover"
                  >
                    LOAD SAMPLE DATA ↗
                  </button>
                </div>

                <p className="mt-4 text-center font-mono text-[11px] leading-[14px] text-muted">
                  Sample data is synthetic.
                </p>
              </div>
            </div>

            {(error || externalError) && (
              <p
                role="alert"
                className="mt-3 text-center font-mono text-xs font-semibold text-alert"
              >
                {error ?? externalError}
              </p>
            )}
          </section>

          {/* 4. Three cards (mt-16 = 64px) */}
          <section className="mt-16 mb-20 w-full">
            <div className="mx-auto grid max-w-[1080px] grid-cols-1 gap-6 md:grid-cols-3">
              {featureCards.map((card) => (
                <div
                  key={card.title}
                  className="flex flex-col justify-between border-[1.5px] border-ink bg-surface p-6 shadow-hard"
                >
                  <div>
                    <div className="mb-2 flex items-center justify-between font-mono text-base font-bold uppercase text-ink">
                      <span>{card.title}</span>
                      <span
                        className={`inline-block h-[10px] w-[10px] border-[1.5px] border-ink ${card.squareClass}`}
                      />
                    </div>
                    <p className="font-sans text-xs leading-relaxed text-muted">
                      {card.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  )
}
