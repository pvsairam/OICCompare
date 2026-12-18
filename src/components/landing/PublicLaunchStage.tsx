import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  Cloud,
  FileArchive,
  GitCompare,
  Lock,
  Moon,
  Sun,
  Upload,
} from 'lucide-react';
import { DEMO_SCENARIOS, type DemoScenarioPair } from '../../engine/demo/sampleArchives';

interface Props {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onExploreFile: (file: File) => void;
  onCompareFiles: (before: File, after: File) => void;
  onLaunchDemo: (scenario: DemoScenarioPair) => void;
  onOpenOracleConnector: () => void;
  loadingLabel: string | null;
  errorMessage: string | null;
}

export const PublicLaunchStage: React.FC<Props> = ({
  theme,
  onToggleTheme,
  onExploreFile,
  onCompareFiles,
  onLaunchDemo,
  onOpenOracleConnector,
  loadingLabel,
  errorMessage,
}) => {
  const [slotBefore, setSlotBefore] = useState<File | null>(null);
  const [slotAfter, setSlotAfter] = useState<File | null>(null);
  const [dragTarget, setDragTarget] = useState<'before' | 'after' | null>(null);

  const beforeInputRef = useRef<HTMLInputElement>(null);
  const afterInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = (slot: 'before' | 'after', e: React.DragEvent) => {
    e.preventDefault();
    setDragTarget(null);
    const files = Array.from(e.dataTransfer.files);
    if (files.length >= 2) {
      setSlotBefore(files[0]);
      setSlotAfter(files[1]);
      // Auto-launch comparison immediately when user drops 2 archives!
      onCompareFiles(files[0], files[1]);
    } else if (files.length === 1) {
      if (slot === 'before') {
        setSlotBefore(files[0]);
        if (slotAfter) onCompareFiles(files[0], slotAfter);
      } else {
        setSlotAfter(files[0]);
        if (slotBefore) onCompareFiles(slotBefore, files[0]);
      }
    }
  };

  const handleRunLocal = () => {
    if (slotBefore && slotAfter) onCompareFiles(slotBefore, slotAfter);
    else if (slotBefore) onExploreFile(slotBefore);
    else if (slotAfter) onExploreFile(slotAfter);
  };

  const hasFiles = Boolean(slotBefore || slotAfter);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] selection:bg-[var(--accent-blueprint-soft)]">
      {/* Subtle Top Radial Ambient Light (Zero Purple: Warm Titanium / Studio Keylight) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[520px] opacity-60"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(ellipse 65% 50% at 50% -12%, rgba(59, 130, 246, 0.14), transparent 72%)'
              : 'radial-gradient(ellipse 65% 50% at 50% -12%, rgba(0, 102, 204, 0.07), transparent 72%)',
        }}
      />

      {/* Minimal Translucent Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-6 md:px-12 border-b border-[var(--border-subtle)] studio-bar flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-[8px] bg-[var(--ink-primary)] text-[var(--ink-inverse)] flex items-center justify-center shadow-sm">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="4.5" cy="4.5" r="2.25" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="11.5" cy="11.5" r="2.25" stroke="currentColor" strokeWidth="1.6" />
              <path
                d="M6.75 4.5H9.5C10.6 4.5 11.5 5.4 11.5 6.5V9.25"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <span className="font-display text-[15px] font-semibold tracking-[-0.025em]">
            OIC Compare
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] text-[var(--ink-muted)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
            <Lock size={11} className="text-[var(--diff-added)]" />
            <span>Processed locally in browser</span>
          </span>

          <button
            type="button"
            onClick={onOpenOracleConnector}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] transition-colors"
          >
            <Cloud size={13} />
            <span>Connect OIC</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle appearance"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] transition-colors"
          >
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
          </button>
        </div>
      </header>

      {/* Centerpiece Editorial Stage */}
      <main className="relative z-10 flex-1 flex flex-col items-center px-6 pt-16 pb-20 max-w-[1120px] w-full mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="text-center max-w-[680px] space-y-4"
        >
          <h1 className="font-display text-[38px] sm:text-[50px] font-semibold leading-[1.08] tracking-[-0.035em] text-[var(--ink-primary)]">
            Compare Oracle Integration Cloud files in seconds.
          </h1>
          <p className="text-[16px] sm:text-[17px] leading-[1.6] text-[var(--ink-secondary)] font-normal">
            Drop one .iar, .car, or .par file to inspect how it works, or drop two files to see
            every added step, changed mapping, and connection update. Everything stays private on
            your computer.
          </p>
        </motion.div>

        {/* Sculpted Dual Archive Drop Stage */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          style={{
            boxShadow: 'var(--shadow-instrument)',
          }}
          className="mt-10 w-full max-w-[780px] rounded-[22px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-3"
        >
          <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Archive A Well */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragTarget('before');
              }}
              onDragLeave={() => setDragTarget(null)}
              onDrop={(e) => handleDrop('before', e)}
              onClick={() => beforeInputRef.current?.click()}
              className={`group cursor-pointer rounded-[16px] p-6 border transition-all duration-200 flex flex-col justify-between min-h-[146px] ${
                dragTarget === 'before'
                  ? 'border-[var(--accent-blueprint)] bg-[var(--accent-blueprint-soft)] scale-[0.995]'
                  : slotBefore
                  ? 'border-[var(--diff-added-border)] bg-[var(--diff-added-bg)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <input
                ref={beforeInputRef}
                type="file"
                accept=".iar,.car,.par,.zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  setSlotBefore(file);
                  if (file && slotAfter) onCompareFiles(file, slotAfter);
                }}
              />
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--ink-muted)]">
                  1. Old / Original File
                </span>
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                    slotBefore
                      ? 'bg-[var(--diff-added)] text-white'
                      : 'bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] group-hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {slotBefore ? <Check size={13} /> : <Upload size={13} />}
                </div>
              </div>

              <div className="mt-4">
                {slotBefore ? (
                  <>
                    <div className="text-[14px] font-semibold text-[var(--ink-primary)] truncate">
                      {slotBefore.name}
                    </div>
                    <div className="font-mono-tech text-[11.5px] text-[var(--diff-added)] mt-0.5">
                      {(slotBefore.size / 1024).toFixed(1)} KB · Ready
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[14.5px] font-medium text-[var(--ink-primary)]">
                      Drop or click to choose a file
                    </div>
                    <div className="text-[12.5px] text-[var(--ink-muted)] mt-0.5">
                      Supports .iar, .car, and .par files
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Center Connector Medallion */}
            <div
              aria-hidden="true"
              className="hidden sm:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[var(--bg-panel)] border border-[var(--border-strong)] items-center justify-center text-[var(--ink-muted)] shadow-sm"
            >
              <GitCompare size={13} />
            </div>

            {/* Archive B Well */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragTarget('after');
              }}
              onDragLeave={() => setDragTarget(null)}
              onDrop={(e) => handleDrop('after', e)}
              onClick={() => afterInputRef.current?.click()}
              className={`group cursor-pointer rounded-[16px] p-6 border transition-all duration-200 flex flex-col justify-between min-h-[146px] ${
                dragTarget === 'after'
                  ? 'border-[var(--accent-blueprint)] bg-[var(--accent-blueprint-soft)] scale-[0.995]'
                  : slotAfter
                  ? 'border-[var(--accent-blueprint)] bg-[var(--accent-blueprint-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <input
                ref={afterInputRef}
                type="file"
                accept=".iar,.car,.par,.zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  setSlotAfter(file);
                  if (file && slotBefore) onCompareFiles(slotBefore, file);
                }}
              />
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--ink-muted)]">
                  2. New / Updated File <span className="opacity-60">(optional)</span>
                </span>
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                    slotAfter
                      ? 'bg-[var(--accent-blueprint)] text-white'
                      : 'bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] group-hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {slotAfter ? <Check size={13} /> : <FileArchive size={13} />}
                </div>
              </div>

              <div className="mt-4">
                {slotAfter ? (
                  <>
                    <div className="text-[14px] font-semibold text-[var(--ink-primary)] truncate">
                      {slotAfter.name}
                    </div>
                    <div className="font-mono-tech text-[11.5px] text-[var(--accent-blueprint)] mt-0.5">
                      {(slotAfter.size / 1024).toFixed(1)} KB · Ready
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[14.5px] font-medium text-[var(--ink-primary)]">
                      Drop second file to compare
                    </div>
                    <div className="text-[12.5px] text-[var(--ink-muted)] mt-0.5">
                      Comparison starts automatically when both are added
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {errorMessage && (
            <div className="mt-3 px-4 py-2.5 rounded-[12px] bg-[var(--diff-removed-bg)] border border-[var(--diff-removed-border)] text-[12.5px] text-[var(--diff-removed)]">
              {errorMessage}
            </div>
          )}

          {/* Action Bar inside Stage */}
          <div className="mt-3 px-3 py-2 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[12px] text-[var(--ink-muted)]">
              Runs locally in your browser. Files are never uploaded to any server.
            </div>
            <button
              type="button"
              disabled={!hasFiles || Boolean(loadingLabel)}
              onClick={handleRunLocal}
              style={{
                background: hasFiles
                  ? 'linear-gradient(135deg, #0f62fe, #0284c7)'
                  : undefined,
              }}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-[13.5px] font-semibold bg-[var(--ink-primary)] text-white shadow-md hover:opacity-92 disabled:opacity-30 transition-all cursor-pointer disabled:cursor-not-allowed"
            >
              <span>
                {loadingLabel
                  ? loadingLabel
                  : slotBefore && slotAfter
                  ? 'Compare Both Files'
                  : 'Inspect This File'}
              </span>
              <ArrowRight size={14} />
            </button>
          </div>
        </motion.div>

        {/* Quiet Single-Line Sample Links */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.18 }}
          className="mt-6 flex flex-wrap items-center justify-center gap-2 text-[12.5px] text-[var(--ink-muted)]"
        >
          <span>Want to see how it works first? Try a sample:</span>
          {DEMO_SCENARIOS.map((sc) => (
            <button
              key={sc.id}
              type="button"
              disabled={Boolean(loadingLabel)}
              onClick={() => onLaunchDemo(sc)}
              className="px-3 py-1 rounded-full text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] transition-colors cursor-pointer"
            >
              {sc.id === 'order-to-cash-iar'
                ? 'Order Sync (.iar)'
                : sc.id === 'finance-gen3-car'
                ? 'Finance Project (.car)'
                : 'Large Flow (125 steps)'}
            </button>
          ))}
        </motion.div>

        {/* Visual Preview Window */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.22, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => !loadingLabel && onLaunchDemo(DEMO_SCENARIOS[0])}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !loadingLabel) {
              onLaunchDemo(DEMO_SCENARIOS[0]);
            }
          }}
          style={{ boxShadow: 'var(--shadow-instrument)' }}
          className="group mt-14 w-full rounded-[20px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] overflow-hidden cursor-pointer transition-transform duration-300 hover:border-[var(--border-strong)]"
        >
          {/* Minimal Studio Window Chrome */}
          <div className="h-11 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-rail)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
              <span className="ml-3 text-[12px] font-medium text-[var(--ink-secondary)]">
                ERP_ORDER_SYNC · v1.0.0 → v2.1.0
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11.5px] text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)] transition-colors">
              <span>Click to open interactive canvas</span>
              <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
            </div>
          </div>

          {/* Crisp Interactive Visual Diff Schematic Preview */}
          <div className="relative p-8 sm:p-10 studio-canvas-bg overflow-x-auto">
            <div className="min-w-[820px] flex items-center justify-between gap-5">
              {/* Node 1: Trigger */}
              <div
                style={{ boxShadow: 'var(--shadow-node)' }}
                className="w-[188px] rounded-[14px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-3.5"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-[9px] bg-[#2563eb]/15 text-[#3b82f6] flex items-center justify-center text-[11px] font-bold">
                    IN
                  </div>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-[var(--ink-primary)] truncate">
                      ReceiveSalesOrder
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)] truncate">
                      REST · POST
                    </div>
                  </div>
                </div>
              </div>

              <svg width="36" height="14" className="shrink-0 text-[var(--border-strong)]">
                <path d="M0 7 H30 M26 3 L31 7 L26 11" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              </svg>

              {/* Node 2: Renamed Invoke */}
              <div
                style={{ boxShadow: 'var(--shadow-node)' }}
                className="w-[214px] rounded-[14px] bg-[var(--bg-panel)] border border-[var(--diff-moved-border)] p-3.5"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10.5px] font-medium text-[var(--diff-moved)] bg-[var(--diff-moved-bg)] px-2 py-0.5 rounded-full">
                    Renamed
                  </span>
                  <span className="font-mono-tech text-[10px] text-[var(--ink-muted)]">REST</span>
                </div>
                <div className="text-[12.5px] font-semibold text-[var(--ink-primary)] truncate">
                  EnrichCustomerProfile
                </div>
                <div className="font-mono-tech text-[10.5px] text-[var(--ink-muted)] line-through truncate mt-0.5">
                  EnrichCustomer
                </div>
              </div>

              <svg width="36" height="68" className="shrink-0">
                <path d="M0 34 C18 34, 18 14, 34 14" stroke="var(--diff-added)" strokeWidth="1.6" fill="none" />
                <path d="M0 34 C18 34, 18 54, 34 54" stroke="var(--diff-removed)" strokeWidth="1.4" strokeDasharray="4 3" fill="none" />
              </svg>

              {/* Branch Stack: Added Parallel + Ghosted Removed */}
              <div className="flex flex-col gap-3">
                <div
                  style={{ boxShadow: 'var(--shadow-node)' }}
                  className="w-[220px] rounded-[14px] bg-[var(--bg-panel)] border border-[var(--diff-added-border)] p-3.5"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10.5px] font-medium text-[var(--diff-added)] bg-[var(--diff-added-bg)] px-2 py-0.5 rounded-full">
                      Added · Parallel
                    </span>
                  </div>
                  <div className="text-[12.5px] font-semibold text-[var(--ink-primary)] truncate">
                    ParallelRiskAndTaxChecks
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                    Tax Engine + Credit Score
                  </div>
                </div>

                <div className="w-[220px] rounded-[14px] bg-[var(--diff-removed-bg)] border border-dashed border-[var(--diff-removed-border)] px-3.5 py-2.5 opacity-80">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[var(--diff-removed)] line-through truncate">
                      LegacyCreditCheck
                    </span>
                    <span className="text-[10px] font-medium text-[var(--diff-removed)]">
                      Removed
                    </span>
                  </div>
                </div>
              </div>

              <svg width="36" height="14" className="shrink-0 text-[var(--diff-modified)]">
                <path d="M0 7 H30 M26 3 L31 7 L26 11" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              </svg>

              {/* Node 4: Modified Switch */}
              <div
                style={{ boxShadow: 'var(--shadow-node)' }}
                className="w-[216px] rounded-[14px] bg-[var(--bg-panel)] border border-[var(--diff-modified-border)] p-3.5"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10.5px] font-medium text-[var(--diff-modified)] bg-[var(--diff-modified-bg)] px-2 py-0.5 rounded-full">
                    Modified
                  </span>
                  <span className="text-[10.5px] text-[var(--ink-muted)]">Switch</span>
                </div>
                <div className="text-[12.5px] font-semibold text-[var(--ink-primary)] truncate">
                  HighValueOrder
                </div>
                <div className="font-mono-tech text-[10.5px] text-[var(--diff-modified)] mt-1 truncate">
                  $vOrderTotal &gt;= 25000
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </main>

      <footer className="relative z-10 border-t border-[var(--border-subtle)] px-6 md:px-12 py-4 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[var(--ink-muted)]">
        <span>OIC Compare · Local browser-first compare tool for Oracle Integration Cloud</span>
        <div className="flex items-center gap-4">
          <span>Supports .iar, .car, and .par archives</span>
          <a
            href="https://github.com/pvsairam/OICCompare"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline underline-offset-4"
          >
            GitHub
          </a>
        </div>
      </footer>
    </div>
  );
};
