import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'motion/react';
import {
  AlertTriangle,
  ChevronLeft,
  Cloud,
  Code2,
  Cpu,
  Download,
  FolderSearch,
  GitBranch,
  LayoutList,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  Shuffle,
  Sliders,
  Sun,
  Workflow,
} from 'lucide-react';
import type {
  ActivityDiffItem,
  ArchiveComparisonResult,
  CanonicalActivity,
  ComparisonRulesConfig,
  ParsedArchive,
  RiskLevel,
} from './engine/model/canonical';
import { DEFAULT_COMPARISON_RULES } from './engine/model/canonical';
import type { DemoScenarioPair } from './engine/demo/sampleArchives';
import type { RedactionMode } from './engine/security/archiveGuard';
import { compareArchivesAsync, layoutGraphAsync, parseArchiveAsync } from './workers/engineClient';
import { PublicLaunchStage } from './components/landing/PublicLaunchStage';
import { FlowComparisonCanvas } from './components/canvas/FlowComparisonCanvas';
import { ContextualInspector } from './components/inspector/ContextualInspector';
import { SourceCodeDiffView } from './components/views/SourceCodeDiffView';
import { MappingIntelligenceView } from './components/views/MappingIntelligenceView';
import { DependencyGraphView } from './components/views/DependencyGraphView';
import { ArchiveExplorerView } from './components/views/ArchiveExplorerView';
import { ComparisonSummaryView } from './components/views/ComparisonSummaryView';
import { ReportBuilderModal } from './components/modals/ReportBuilderModal';
import {
  buildSingleIntegrationGraph,
  buildUnifiedComparisonGraph,
} from './engine/graph/workflowGraph';
import { generateStandaloneHtmlReport } from './engine/reports/htmlReportGenerator';
import { triggerFileDownload } from './engine/reports/exporters';
import { OracleConnectModal } from './components/modals/OracleConnectModal';
import { ComparisonRulesModal } from './components/modals/ComparisonRulesModal';
import { AiAdvisorModal } from './components/modals/AiAdvisorModal';
import { OicActivityIcon } from './components/icons/OicActivityIcon';

type WorkspaceTab = 'summary' | 'flow' | 'source' | 'mappings' | 'dependencies' | 'explorer';

const RISK_DOT: Record<RiskLevel, string> = {
  critical: 'var(--diff-removed)',
  high: 'var(--diff-modified)',
  medium: 'var(--diff-moved)',
  low: 'var(--diff-added)',
  noise: 'var(--diff-noise)',
};

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [redactionMode, setRedactionMode] = useState<RedactionMode>('secrets-only');
  const [rules, setRules] = useState<ComparisonRulesConfig>(DEFAULT_COMPARISON_RULES);

  const [beforeArchive, setBeforeArchive] = useState<ParsedArchive | null>(null);
  const [afterArchive, setAfterArchive] = useState<ParsedArchive | null>(null);
  const [comparison, setComparison] = useState<ArchiveComparisonResult | null>(null);

  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('flow');
  const [selectedIntKey, setSelectedIntKey] = useState<string>('');
  const [selectedActivity, setSelectedActivity] = useState<CanonicalActivity | null>(null);
  const [selectedDiffItem, setSelectedDiffItem] = useState<ActivityDiffItem | undefined>(undefined);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [leftRailOpen, setLeftRailOpen] = useState(true);
  const [railTab, setRailTab] = useState<'findings' | 'outline'>('findings');
  const [riskFilter, setRiskFilter] = useState<'all' | RiskLevel>('all');
  const [jumpSourceFile, setJumpSourceFile] = useState<string | null>(null);
  const [jumpMappingName, setJumpMappingName] = useState<string | null>(null);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [oracleModalOpen, setOracleModalOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!beforeArchive || !afterArchive) return;
    let cancelled = false;
    compareArchivesAsync(beforeArchive, afterArchive, rules)
      .then((res) => {
        if (!cancelled) {
          setComparison(res);
          if (!selectedIntKey && res.integrationComparisons[0]) {
            setSelectedIntKey(res.integrationComparisons[0].integrationKey);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [beforeArchive, afterArchive, rules]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'Escape') {
        setReportModalOpen(false);
        setOracleModalOpen(false);
        setRulesModalOpen(false);
        setAiModalOpen(false);
      } else if (beforeArchive || afterArchive) {
        if (e.key === '1' && comparison) setActiveTab('summary');
        if (e.key === '2') setActiveTab('flow');
        if (e.key === '3' && comparison) setActiveTab('source');
        if (e.key === '4') setActiveTab('mappings');
        if (e.key === '5') setActiveTab('dependencies');
        if (e.key === '6') setActiveTab('explorer');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [beforeArchive, afterArchive, comparison]);

  const workspaceMode: 'landing' | 'explore' | 'compare' =
    beforeArchive && afterArchive && comparison
      ? 'compare'
      : beforeArchive || afterArchive
      ? 'explore'
      : 'landing';

  const activeArchive = afterArchive || beforeArchive;

  const activeIntegrationComparison = useMemo(() => {
    if (!comparison) return undefined;
    return (
      comparison.integrationComparisons.find((ic) => ic.integrationKey === selectedIntKey) ||
      comparison.integrationComparisons[0]
    );
  }, [comparison, selectedIntKey]);

  const activeSingleIntegration = useMemo(() => {
    if (workspaceMode === 'compare') {
      return activeIntegrationComparison?.after || activeIntegrationComparison?.before;
    }
    if (!activeArchive) return undefined;
    return (
      activeArchive.integrations.find((i) => i.code === selectedIntKey) ||
      activeArchive.integrations[0]
    );
  }, [workspaceMode, activeIntegrationComparison, activeArchive, selectedIntKey]);

  const handleExploreFile = async (file: File) => {
    setErrorMessage(null);
    setLoadingLabel(`Parsing ${file.name}…`);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = await parseArchiveAsync(bytes, file.name);
      setBeforeArchive(parsed);
      setAfterArchive(null);
      setComparison(null);
      setSelectedIntKey(parsed.integrations[0]?.code || '');
      setSelectedActivity(parsed.integrations[0]?.flatActivities[0] || null);
      setSelectedDiffItem(undefined);
      setRailTab('outline');
      setActiveTab('flow');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingLabel(null);
    }
  };

  const handleCompareBytes = async (
    bBytes: Uint8Array,
    bName: string,
    aBytes: Uint8Array,
    aName: string
  ) => {
    setErrorMessage(null);
    setLoadingLabel('Analyzing archives locally…');
    try {
      const [parsedBefore, parsedAfter] = await Promise.all([
        parseArchiveAsync(bBytes, bName),
        parseArchiveAsync(aBytes, aName),
      ]);
      const cmp = await compareArchivesAsync(parsedBefore, parsedAfter, rules);
      setBeforeArchive(parsedBefore);
      setAfterArchive(parsedAfter);
      setComparison(cmp);
      const firstInt = cmp.integrationComparisons[0];
      setSelectedIntKey(firstInt?.integrationKey || '');
      const firstChanged = firstInt?.activityDiffs.find((d) => d.status !== 'unchanged');
      setSelectedActivity(
        firstChanged?.after || firstChanged?.before || firstInt?.after?.flatActivities[0] || null
      );
      setSelectedDiffItem(firstChanged);
      setRailTab('findings');
      setActiveTab('summary');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingLabel(null);
    }
  };

  const handleCompareFiles = async (before: File, after: File) => {
    const [bBuf, aBuf] = await Promise.all([before.arrayBuffer(), after.arrayBuffer()]);
    await handleCompareBytes(new Uint8Array(bBuf), before.name, new Uint8Array(aBuf), after.name);
  };

  const handleLaunchDemo = async (scenario: DemoScenarioPair) => {
    const bBytes = scenario.buildBefore();
    const aBytes = scenario.buildAfter();
    await handleCompareBytes(bBytes, scenario.beforeFilename, aBytes, scenario.afterFilename);
  };

  const handleOracleLoadedArchive = async (
    slot: 'before' | 'after',
    bytes: Uint8Array,
    filename: string
  ) => {
    setErrorMessage(null);
    setLoadingLabel(`Parsing ${filename}…`);
    try {
      const parsed = await parseArchiveAsync(bytes, filename);
      if (slot === 'before') {
        setBeforeArchive(parsed);
        if (!afterArchive) setSelectedIntKey(parsed.integrations[0]?.code || '');
      } else {
        setAfterArchive(parsed);
        if (!beforeArchive) setSelectedIntKey(parsed.integrations[0]?.code || '');
      }
      setActiveTab('flow');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingLabel(null);
    }
  };

  const handleSelectActivity = useCallback(
    (act: CanonicalActivity, diffItem?: ActivityDiffItem) => {
      setSelectedActivity(act);
      setSelectedDiffItem(diffItem);
      setInspectorOpen(true);
    },
    []
  );

  const handleJumpToSource = useCallback(
    (filePath: string) => {
      setJumpSourceFile(filePath);
      setActiveTab(comparison ? 'source' : 'explorer');
    },
    [comparison]
  );

  const handleJumpToMapping = useCallback((mappingName: string) => {
    setJumpMappingName(mappingName);
    setActiveTab('mappings');
  }, []);

  const handleJumpToActivityId = useCallback(
    (activityId: string) => {
      const targetAct =
        activeIntegrationComparison?.after?.flatActivities.find((a) => a.id === activityId) ||
        activeIntegrationComparison?.before?.flatActivities.find((a) => a.id === activityId) ||
        activeSingleIntegration?.flatActivities.find((a) => a.id === activityId);
      const targetDiff =
        activeIntegrationComparison?.activityDiffs.find((d) => d.after?.id === activityId) ||
        activeIntegrationComparison?.activityDiffs.find((d) => d.before?.id === activityId);
      if (targetAct) {
        setSelectedActivity(targetAct);
        setSelectedDiffItem(targetDiff);
        setInspectorOpen(true);
        setActiveTab('flow');
      }
    },
    [activeIntegrationComparison, activeSingleIntegration]
  );

  const filteredFindings = useMemo(() => {
    const list = activeIntegrationComparison?.findings ?? comparison?.allFindings ?? [];
    if (riskFilter === 'all') return list;
    return list.filter((f) => f.risk === riskFilter);
  }, [activeIntegrationComparison, comparison, riskFilter]);

  const linkedMappingDiff = useMemo(() => {
    if (!selectedActivity || !activeIntegrationComparison) return undefined;
    return activeIntegrationComparison.mappingDiffs.find(
      (m) =>
        m.linkedActivityId === selectedActivity.id ||
        m.linkedActivityName === selectedActivity.name ||
        (selectedActivity.mappingFilePath &&
          (m.afterPath === selectedActivity.mappingFilePath ||
            m.beforePath === selectedActivity.mappingFilePath))
    );
  }, [selectedActivity, activeIntegrationComparison]);

  const handleQuickDownloadHtml = useCallback(async () => {
    if (!comparison) return;
    const primary = activeIntegrationComparison || comparison.integrationComparisons[0];
    let diagrams;
    if (primary) {
      const [unified, original, updated] = await Promise.all([
        layoutGraphAsync(buildUnifiedComparisonGraph(primary), 'DOWN'),
        primary.before
          ? layoutGraphAsync(buildSingleIntegrationGraph(primary.before, 'before', primary), 'DOWN')
          : Promise.resolve(undefined),
        primary.after
          ? layoutGraphAsync(buildSingleIntegrationGraph(primary.after, 'after', primary), 'DOWN')
          : Promise.resolve(undefined),
      ]);
      diagrams = { unified, original, updated };
    }
    const html = generateStandaloneHtmlReport(
      comparison,
      {
        template: 'technical-comparison',
        redactionMode,
        includeSourceDiffs: true,
        includeMappings: true,
        includeIgnoredNoise: true,
        includeDiagrams: true,
      },
      diagrams
    );
    const slug = (primary?.code || 'oic-compare').toLowerCase();
    triggerFileDownload(html, `${slug}-comparison-report.html`, 'text/html;charset=utf-8');
  }, [comparison, activeIntegrationComparison, redactionMode]);

  const cycleRedaction = () => {
    setRedactionMode((curr) =>
      curr === 'secrets-only'
        ? 'strict-enterprise'
        : curr === 'strict-enterprise'
        ? 'none'
        : 'secrets-only'
    );
  };

  if (workspaceMode === 'landing') {
    return (
      <MotionConfig reducedMotion="user">
        <PublicLaunchStage
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onExploreFile={handleExploreFile}
          onCompareFiles={handleCompareFiles}
          onLaunchDemo={handleLaunchDemo}
          onOpenOracleConnector={() => setOracleModalOpen(true)}
          loadingLabel={loadingLabel}
          errorMessage={errorMessage}
        />
        <OracleConnectModal
          open={oracleModalOpen}
          onClose={() => setOracleModalOpen(false)}
          onLoadedArchive={handleOracleLoadedArchive}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-screen w-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] overflow-hidden">
        {/* Refined Studio Top Header Bar */}
        <header className="h-13 shrink-0 px-4 studio-bar border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 z-30">
          {/* Left: Back + Brand + Integration Context */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setBeforeArchive(null);
                setAfterArchive(null);
                setComparison(null);
                setSelectedActivity(null);
              }}
              title="Back to Archive Stage"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <ChevronLeft size={14} />
              <span className="font-display font-semibold text-[var(--ink-primary)] hidden sm:inline">
                OIC Compare
              </span>
            </button>

            <button
              type="button"
              onClick={() => setLeftRailOpen((o) => !o)}
              title={leftRailOpen ? 'Hide sidebar' : 'Show sidebar'}
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] transition-colors cursor-pointer"
            >
              {leftRailOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
            </button>

            {workspaceMode === 'compare' && comparison ? (
              <select
                aria-label="Select integration"
                value={activeIntegrationComparison?.integrationKey || ''}
                onChange={(e) => {
                  setSelectedIntKey(e.target.value);
                  setSelectedActivity(null);
                }}
                className="max-w-[230px] px-3 py-1.5 rounded-full text-[12.5px] font-medium bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-primary)] truncate focus:outline-none focus:border-[var(--accent-blueprint)]"
              >
                {comparison.integrationComparisons.map((ic) => (
                  <option key={ic.integrationKey} value={ic.integrationKey}>
                    {ic.name}
                  </option>
                ))}
              </select>
            ) : activeArchive ? (
              <select
                aria-label="Select integration"
                value={activeSingleIntegration?.code || ''}
                onChange={(e) => setSelectedIntKey(e.target.value)}
                className="max-w-[240px] px-3 py-1.5 rounded-full text-[12.5px] font-medium bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-primary)]"
              >
                {activeArchive.integrations.map((intg) => (
                  <option key={intg.id} value={intg.code}>
                    {intg.name} · v{intg.version}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {/* Center: Clean Segmented Workspace Switcher */}
          <nav
            aria-label="Workspace views"
            className="inline-flex items-center p-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
          >
            {(
              [
                { id: 'summary', label: 'Summary', icon: LayoutList, show: workspaceMode === 'compare' },
                { id: 'flow', label: 'Flow Diagram', icon: Workflow, show: true },
                { id: 'mappings', label: 'Field Mappings', icon: Shuffle, show: true },
                { id: 'source', label: 'Code Diff', icon: Code2, show: workspaceMode === 'compare' },
                { id: 'dependencies', label: 'Connections', icon: GitBranch, show: true },
                { id: 'explorer', label: 'All Files', icon: FolderSearch, show: true },
              ] as {
                id: WorkspaceTab;
                label: string;
                icon: React.FC<{ size?: number }>;
                show: boolean;
              }[]
            )
              .filter((t) => t.show)
              .map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <Icon size={13} />
                    <span className="hidden md:inline">{t.label}</span>
                  </button>
                );
              })}
          </nav>

          {/* Right: Compact Precision Tools & Export */}
          <div className="flex items-center gap-1.5 shrink-0">
            {comparison && (
              <button
                type="button"
                onClick={() => setRulesModalOpen(true)}
                title="Comparison rules & ignored noise ledger"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] transition-colors cursor-pointer"
              >
                <Sliders size={12} />
                <span className="hidden lg:inline">Rules</span>
                {comparison.allIgnoredDifferences.length > 0 && (
                  <span className="font-mono-tech text-[10.5px] px-1.5 py-[1px] rounded-full bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
                    {comparison.allIgnoredDifferences.length}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={cycleRedaction}
              title="Toggle Sensitive Data Redaction"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[12px] font-medium border transition-colors cursor-pointer ${
                redactionMode !== 'none'
                  ? 'border-[var(--diff-added-border)] bg-[var(--diff-added-bg)] text-[var(--diff-added)]'
                  : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Shield size={12} />
              <span className="hidden xl:inline">
                {redactionMode === 'secrets-only'
                  ? 'Secrets Masked'
                  : redactionMode === 'strict-enterprise'
                  ? 'Strict Mask'
                  : 'Unmasked'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setOracleModalOpen(true)}
              title="Oracle Integration Cloud Gen3 Connector"
              className="w-8 h-8 rounded-full flex items-center justify-center border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] transition-colors cursor-pointer"
            >
              <Cloud size={13} />
            </button>

            {comparison && (
              <button
                type="button"
                onClick={() => setAiModalOpen(true)}
                title="Optional AI Release Summary"
                className="w-8 h-8 rounded-full flex items-center justify-center border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] transition-colors cursor-pointer"
              >
                <Cpu size={13} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              style={{ background: 'linear-gradient(135deg, #c74634, #e05a3f)' }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[12px] font-semibold text-white shadow-sm hover:opacity-92 transition-opacity cursor-pointer"
            >
              <Download size={12} />
              <span>Download Report</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label="Toggle theme"
              className="w-8 h-8 rounded-full flex items-center justify-center border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] transition-colors cursor-pointer"
            >
              {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
            </button>
          </div>
        </header>

        {/* Main Workspace Canvas + Sidebars */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Structural Rail */}
          {leftRailOpen && (
            <aside className="w-[288px] shrink-0 flex flex-col bg-[var(--bg-rail)] border-r border-[var(--border-hairline)] overflow-hidden">
              {comparison && (
                <div className="p-3.5 border-b border-[var(--border-subtle)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[11px] font-medium px-2.5 py-0.5 rounded-full capitalize"
                      style={{
                        backgroundColor:
                          comparison.verdict === 'analyzed-with-limitations'
                            ? 'var(--diff-removed-bg)'
                            : comparison.verdict === 'changed'
                            ? 'var(--diff-modified-bg)'
                            : 'var(--diff-added-bg)',
                        color:
                          comparison.verdict === 'analyzed-with-limitations'
                            ? 'var(--diff-removed)'
                            : comparison.verdict === 'changed'
                            ? 'var(--diff-modified)'
                            : 'var(--diff-added)',
                      }}
                    >
                      {comparison.verdict.replace(/-/g, ' ')}
                    </span>
                    <span className="font-mono-tech text-[10.5px] text-[var(--ink-muted)]">
                      {comparison.compareDurationMs}ms
                    </span>
                  </div>

                  {activeIntegrationComparison && (
                    <div className="grid grid-cols-4 gap-1.5 font-mono-tech text-[11px] text-center">
                      <div className="py-1 rounded-[8px] bg-[var(--diff-added-bg)] text-[var(--diff-added)] font-semibold">
                        +{activeIntegrationComparison.summary.addedActivities}
                      </div>
                      <div className="py-1 rounded-[8px] bg-[var(--diff-removed-bg)] text-[var(--diff-removed)] font-semibold">
                        −{activeIntegrationComparison.summary.removedActivities}
                      </div>
                      <div className="py-1 rounded-[8px] bg-[var(--diff-modified-bg)] text-[var(--diff-modified)] font-semibold">
                        ~{activeIntegrationComparison.summary.modifiedActivities}
                      </div>
                      <div className="py-1 rounded-[8px] bg-[var(--diff-moved-bg)] text-[var(--diff-moved)] font-semibold">
                        ↻
                        {activeIntegrationComparison.summary.renamedActivities +
                          activeIntegrationComparison.summary.movedActivities}
                      </div>
                    </div>
                  )}

                  {comparison.unsupportedLimitations.length > 0 && (
                    <div className="flex items-start gap-1.5 text-[11px] text-[var(--diff-removed)]">
                      <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                      <span>
                        {comparison.unsupportedLimitations.length} unanalyzed binary file(s)
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Segmented Sidebar Switch */}
              <div className="p-2.5 pb-1.5">
                <div className="grid grid-cols-2 p-0.5 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                  {comparison && (
                    <button
                      type="button"
                      onClick={() => setRailTab('findings')}
                      className={`py-1 rounded-[8px] text-[11.5px] font-medium transition-all cursor-pointer ${
                        railTab === 'findings'
                          ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      Changes ({filteredFindings.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRailTab('outline')}
                    className={`py-1 rounded-[8px] text-[11.5px] font-medium transition-all cursor-pointer ${
                      !comparison ? 'col-span-2' : ''
                    } ${
                      railTab === 'outline'
                        ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    Steps ({activeSingleIntegration?.flatActivities.length ?? 0})
                  </button>
                </div>

                {railTab === 'findings' && comparison && (
                  <div className="mt-2 flex items-center gap-1 overflow-x-auto">
                    {(['all', 'critical', 'high', 'medium', 'low'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRiskFilter(r)}
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium capitalize transition-colors cursor-pointer ${
                          riskFilter === r
                            ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Scrollable List */}
              <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-1">
                {railTab === 'findings' && comparison ? (
                  filteredFindings.map((f) => {
                    const isActive =
                      selectedActivity &&
                      (f.activityId === selectedActivity.id ||
                        f.activityName === selectedActivity.name);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          if (f.activityId) handleJumpToActivityId(f.activityId);
                          else if (f.category === 'mapping') setActiveTab('mappings');
                          else if (f.category === 'connection' || f.category === 'lookup')
                            setActiveTab('dependencies');
                          else handleJumpToSource(f.evidence.filePath);
                        }}
                        className={`w-full text-left p-2.5 rounded-[10px] space-y-1 transition-all cursor-pointer border ${
                          isActive
                            ? 'bg-[var(--bg-panel)] border-[var(--accent-blueprint)] shadow-sm'
                            : 'bg-transparent border-transparent hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium capitalize text-[var(--ink-muted)]">
                            <span
                              className="w-2 h-2 rounded-full inline-block"
                              style={{ backgroundColor: RISK_DOT[f.risk] }}
                            />
                            {f.risk} · {f.category}
                          </span>
                          {f.evidence.startLine && (
                            <span className="font-mono-tech text-[10px] text-[var(--ink-muted)]">
                              L{f.evidence.startLine}
                            </span>
                          )}
                        </div>
                        <div className="text-[12.5px] font-semibold text-[var(--ink-primary)] leading-snug">
                          {f.activityName || f.title}
                        </div>
                        <div className="text-[11.5px] text-[var(--ink-secondary)] line-clamp-2">
                          {f.whatChanged}
                        </div>
                      </button>
                    );
                  })
                ) : (
                  (activeSingleIntegration?.flatActivities ?? []).map((act) => {
                    const diff =
                      activeIntegrationComparison?.activityDiffs.find((d) => d.after?.id === act.id) ||
                      activeIntegrationComparison?.activityDiffs.find((d) => d.before?.id === act.id);
                    const isSelected = selectedActivity?.id === act.id;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => handleSelectActivity(act, diff)}
                        style={{ paddingLeft: `${10 + Math.min(act.depth, 4) * 12}px` }}
                        className={`w-full text-left pr-2.5 py-1.5 rounded-[8px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--accent-blueprint-soft)] text-[var(--accent-blueprint)] font-medium'
                            : 'hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <OicActivityIcon kind={act.kind} size={13} className="shrink-0 opacity-75" />
                          <span className="text-[12px] truncate text-[var(--ink-primary)]">
                            {act.name}
                          </span>
                        </div>
                        {diff && diff.status !== 'unchanged' && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: RISK_DOT[diff.risk] }}
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </aside>
          )}

          {/* Center Primary Stage */}
          <main className="flex-1 min-w-0 h-full overflow-hidden">
            {activeTab === 'summary' && comparison && (
              <ComparisonSummaryView
                comparison={comparison}
                activeIntegration={activeIntegrationComparison}
                redactionMode={redactionMode}
                onJumpToFlow={(actId) => {
                  if (actId) handleJumpToActivityId(actId);
                  else setActiveTab('flow');
                }}
                onJumpToSource={handleJumpToSource}
                onJumpToMappings={() => setActiveTab('mappings')}
                onQuickDownloadHtml={handleQuickDownloadHtml}
                onOpenReportStudio={() => setReportModalOpen(true)}
                onOpenRules={() => setRulesModalOpen(true)}
              />
            )}

            {activeTab === 'flow' && (
              <FlowComparisonCanvas
                mode={workspaceMode === 'compare' ? 'compare' : 'explore'}
                integration={activeSingleIntegration}
                comparison={activeIntegrationComparison}
                selectedActivityId={selectedActivity?.id ?? null}
                selectedDiffId={selectedDiffItem?.id ?? null}
                onSelectActivity={handleSelectActivity}
              />
            )}

            {activeTab === 'source' && activeIntegrationComparison && (
              <SourceCodeDiffView
                fileDiffs={[
                  ...activeIntegrationComparison.fileDiffs,
                  ...(comparison?.archiveFileDiffs ?? []),
                ]}
                activities={[
                  ...(activeIntegrationComparison.after?.flatActivities ?? []),
                  ...(activeIntegrationComparison.before?.flatActivities ?? []),
                ]}
                initialFilePath={jumpSourceFile}
                redactionMode={redactionMode}
                onJumpToActivity={handleJumpToActivityId}
              />
            )}

            {activeTab === 'mappings' && (
              <MappingIntelligenceView
                mode={workspaceMode === 'compare' ? 'compare' : 'explore'}
                mappings={activeSingleIntegration?.mappings ?? []}
                mappingDiffs={activeIntegrationComparison?.mappingDiffs}
                initialMappingName={jumpMappingName}
                redactionMode={redactionMode}
                onJumpToSource={handleJumpToSource}
              />
            )}

            {activeTab === 'dependencies' && activeArchive && (
              <DependencyGraphView
                archive={activeArchive}
                comparison={comparison ?? undefined}
              />
            )}

            {activeTab === 'explorer' && activeArchive && (
              <ArchiveExplorerView
                archive={activeArchive}
                integration={activeSingleIntegration}
                redactionMode={redactionMode}
              />
            )}
          </main>

          {/* Right Contextual Inspector */}
          {activeTab === 'flow' && inspectorOpen && (
            <div className="w-[356px] shrink-0 h-full overflow-hidden hidden lg:block">
              <ContextualInspector
                activity={selectedActivity}
                diffItem={selectedDiffItem}
                findings={activeIntegrationComparison?.findings ?? []}
                linkedMappingDiff={linkedMappingDiff}
                redactionMode={redactionMode}
                onClose={() => setInspectorOpen(false)}
                onJumpToSource={handleJumpToSource}
                onJumpToMapping={handleJumpToMapping}
              />
            </div>
          )}
        </div>

        {/* Modals */}
        <ReportBuilderModal
          open={reportModalOpen}
          onClose={() => setReportModalOpen(false)}
          comparison={comparison}
          singleIntegration={activeSingleIntegration}
          redactionMode={redactionMode}
          onRedactionModeChange={setRedactionMode}
        />
        <OracleConnectModal
          open={oracleModalOpen}
          onClose={() => setOracleModalOpen(false)}
          onLoadedArchive={handleOracleLoadedArchive}
        />
        <ComparisonRulesModal
          open={rulesModalOpen}
          onClose={() => setRulesModalOpen(false)}
          rules={rules}
          onChangeRules={setRules}
          ignoredDifferences={comparison?.allIgnoredDifferences ?? []}
        />
        <AiAdvisorModal
          open={aiModalOpen}
          onClose={() => setAiModalOpen(false)}
          comparison={comparison}
          redactionMode={redactionMode}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
