/**
 * OIC Compare Canonical Integration Representation (CIR)
 * Framework-independent data model representing Oracle Integration Cloud
 * Gen3 and Gen2 archives (IAR, CAR, PAR) with full source traceability.
 */

export type ArchiveFormat = 'IAR' | 'CAR' | 'PAR' | 'UNKNOWN';

export type EntryCategory =
  | 'project-xml'
  | 'bpel'
  | 'xslt'
  | 'connection'
  | 'jca'
  | 'wsdl'
  | 'xsd'
  | 'json-schema'
  | 'dvm'
  | 'javascript'
  | 'schedule'
  | 'properties'
  | 'project-manifest'
  | 'nested-archive'
  | 'binary'
  | 'other';

export type ParseStatus = 'parsed' | 'metadata-only' | 'unsupported' | 'corrupted';

export interface ArchiveEntryRecord {
  path: string;
  normalizedPath: string;
  byteSize: number;
  compressedSize: number;
  sha256: string;
  category: EntryCategory;
  parseStatus: ParseStatus;
  isText: boolean;
  textContent?: string;
  integrationCode?: string;
  notes?: string;
}

export interface SourceEvidence {
  filePath: string;
  startLine?: number;
  endLine?: number;
  rawSnippet?: string;
}

export type ActivityKind =
  | 'trigger'
  | 'invoke'
  | 'map'
  | 'assign'
  | 'stitch'
  | 'switch'
  | 'case'
  | 'otherwise'
  | 'forEach'
  | 'while'
  | 'scope'
  | 'try'
  | 'parallel'
  | 'branch'
  | 'catch'
  | 'catchAll'
  | 'stageFile'
  | 'logger'
  | 'notification'
  | 'wait'
  | 'throw'
  | 'rethrow'
  | 'stop'
  | 'return'
  | 'callIntegration'
  | 'jsCall'
  | 'unknown';

export interface AssignmentEntry {
  variable: string;
  expression: string;
  operation?: 'assign' | 'append' | 'remove';
  lineNumber?: number;
}

export interface StageFileConfig {
  operation: string; // Read, Write, List, Zip, Unzip, Encrypt, Decrypt, ReadInSegments
  fileName?: string;
  directory?: string;
  schemaRef?: string;
}

export interface CanonicalActivity {
  id: string;
  structuralKey: string;
  rawId?: string;
  name: string;
  kind: ActivityKind;
  rawTag: string;
  description?: string;
  refUri?: string;
  normalizedRefUri?: string;
  adapterName?: string;
  adapterType?: string;
  adapterCode?: string;
  connectionId?: string;
  operation?: string;
  endpoint?: string;
  httpMethod?: string;
  conditionExpression?: string;
  loopExpression?: string;
  loopVariable?: string;
  stageFileConfig?: StageFileConfig;
  assignments?: AssignmentEntry[];
  mappingFilePath?: string;
  targetIntegrationCode?: string;
  jsLibraryRef?: string;
  jsFunctionName?: string;
  logMessage?: string;
  waitDuration?: string;
  faultName?: string;
  properties: Record<string, string>;
  parentId: string | null;
  orderIndex: number;
  depth: number;
  children: CanonicalActivity[];
  faultHandlers: CanonicalActivity[];
  evidence: SourceEvidence;
}

export interface MappingFieldRule {
  id: string;
  targetPath: string;
  sourcePaths: string[];
  xpathExpression: string;
  functionsUsed: string[];
  lookupRefs: LookupReference[];
  isConditional: boolean;
  conditionExpression?: string;
  defaultValue?: string;
  constantValue?: string;
  isCalculation: boolean;
  forEachContext?: string;
  lineNumber?: number;
}

export interface LookupReference {
  dvmPath: string;
  lookupName: string;
  sourceColumn?: string;
  targetColumn?: string;
  defaultValue?: string;
  rawExpression: string;
}

export interface CanonicalMapping {
  id: string;
  name: string;
  filePath: string;
  normalizedPath: string;
  linkedActivityId?: string;
  linkedActivityName?: string;
  sourceSchema?: string;
  targetSchema?: string;
  namespaces: Record<string, string>;
  parameters: string[];
  variables: { name: string; expression: string; lineNumber?: number }[];
  fieldRules: MappingFieldRule[];
  lookupsReferenced: LookupReference[];
  functionsUsed: string[];
  staticAnalysisNotes: string[];
  sha256: string;
}

export interface CanonicalConnection {
  id: string;
  name: string;
  adapterType: string;
  adapterCode?: string;
  role: 'TRIGGER' | 'INVOKE' | 'TRIGGER_AND_INVOKE' | 'UNKNOWN';
  endpointUrl?: string;
  securityPolicy?: string;
  properties: Record<string, string>;
  sourceFile: string;
  usedByIntegrations: string[];
}

export interface CanonicalLookup {
  name: string;
  description?: string;
  columns: string[];
  rows: Record<string, string>[];
  sourceFile: string;
}

export interface CanonicalSchema {
  name: string;
  kind: 'WSDL' | 'XSD' | 'JSON' | 'JCA';
  filePath: string;
  normalizedPath: string;
  targetNamespace?: string;
  operations: string[];
  elements: string[];
  complexTypes: string[];
  properties: Record<string, string>;
  sha256: string;
}

export interface CanonicalJsLibrary {
  name: string;
  filePath: string;
  functions: { name: string; params: string[]; lineNumber?: number }[];
  sha256: string;
}

export interface BusinessIdentifier {
  name: string;
  primary: boolean;
  expression?: string;
  sourceFile: string;
}

export interface ScheduleDefinition {
  frequency?: string;
  icalExpression?: string;
  timezone?: string;
  startDate?: string;
  parameters: { name: string; defaultValue?: string; description?: string }[];
  sourceFile: string;
}

export interface IntegrationVariable {
  name: string;
  dataType?: string;
  scope: 'global' | 'local';
  initialValue?: string;
  sourceFile: string;
}

export interface CanonicalIntegration {
  id: string;
  code: string;
  name: string;
  version: string;
  description?: string;
  pattern: string;
  style?: string;
  packageName?: string;
  projectCode?: string;
  lastUpdatedBy?: string;
  lastUpdatedTime?: string;
  sourceRootPath: string;
  metadataProperties: Record<string, string>;
  businessIdentifiers: BusinessIdentifier[];
  schedule?: ScheduleDefinition;
  variables: IntegrationVariable[];
  activities: CanonicalActivity[]; // root activities in execution order
  flatActivities: CanonicalActivity[]; // pre-order traversal for indexing
  mappings: CanonicalMapping[];
  schemas: CanonicalSchema[];
  connectionsUsed: string[];
  lookupsUsed: string[];
  librariesUsed: string[];
  childIntegrations: string[];
  sourceFiles: ArchiveEntryRecord[];
  parseDiagnostics: DiagnosticMessage[];
}

export interface DiagnosticMessage {
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  filePath?: string;
}

export type SensitiveKind =
  | 'credential'
  | 'secret'
  | 'token'
  | 'private-key'
  | 'jdbc-url'
  | 'endpoint-url'
  | 'email'
  | 'sql-statement';

export interface SensitiveFinding {
  id: string;
  kind: SensitiveKind;
  filePath: string;
  lineNumber?: number;
  fieldHint?: string;
  maskedPreview: string;
  rawMatchLength: number;
  severity: 'high' | 'medium' | 'low';
}

export interface ProjectMetadata {
  code: string;
  name: string;
  version?: string;
  description?: string;
  owner?: string;
  sourceFile: string;
  deployments?: { name: string; integrations: string[] }[];
}

export interface ParsedArchive {
  id: string;
  filename: string;
  format: ArchiveFormat;
  byteSize: number;
  sha256: string;
  parsedAt: string;
  parseDurationMs: number;
  projectMetadata?: ProjectMetadata;
  integrations: CanonicalIntegration[];
  connections: CanonicalConnection[];
  lookups: CanonicalLookup[];
  libraries: CanonicalJsLibrary[];
  entries: ArchiveEntryRecord[];
  unsupportedEntries: ArchiveEntryRecord[];
  corruptedEntries: ArchiveEntryRecord[];
  diagnostics: DiagnosticMessage[];
  sensitiveFindings: SensitiveFinding[];
}

// ============================================================================
// Comparison & Change Intelligence Models
// ============================================================================

export type DiffStatus =
  | 'added'
  | 'removed'
  | 'modified'
  | 'renamed'
  | 'moved'
  | 'unchanged';

export type RiskLevel = 'critical' | 'high' | 'medium' | 'low' | 'noise';

export interface ComparisonRulesConfig {
  ignoreTimestamps: boolean;
  ignoreGeneratedXmlIds: boolean;
  ignoreProcessorNumbers: boolean;
  ignoreNamespacePrefixes: boolean;
  ignoreFormattingWhitespace: boolean;
  ignoreAuditMetadata: boolean;
  ignoreEnvironmentEndpoints: boolean;
  detectRenames: boolean;
  detectMoves: boolean;
}

export const DEFAULT_COMPARISON_RULES: ComparisonRulesConfig = {
  ignoreTimestamps: true,
  ignoreGeneratedXmlIds: true,
  ignoreProcessorNumbers: true,
  ignoreNamespacePrefixes: true,
  ignoreFormattingWhitespace: true,
  ignoreAuditMetadata: true,
  ignoreEnvironmentEndpoints: false,
  detectRenames: true,
  detectMoves: true,
};

export interface IgnoredDifferenceRecord {
  id: string;
  ruleKey: keyof ComparisonRulesConfig;
  ruleLabel: string;
  filePath: string;
  occurrences: number;
  explanation: string;
  sampleBefore?: string;
  sampleAfter?: string;
}

export interface PropertyChange {
  key: string;
  before?: string;
  after?: string;
  isNoise?: boolean;
}

export interface ActivityDiffItem {
  id: string;
  status: DiffStatus;
  before?: CanonicalActivity;
  after?: CanonicalActivity;
  matchConfidence: number;
  matchReason: string;
  propertyChanges: PropertyChange[];
  sequenceChanged: boolean;
  parentChanged: boolean;
  risk: RiskLevel;
  riskRules: string[];
  summary: string;
}

export interface MappingRuleDiff {
  id: string;
  targetPath: string;
  status: 'added' | 'removed' | 'modified' | 'unchanged';
  before?: MappingFieldRule;
  after?: MappingFieldRule;
  changes: string[];
  risk: RiskLevel;
  semanticEquivalenceNote: string;
}

export interface MappingDiffResult {
  id: string;
  mappingName: string;
  beforePath?: string;
  afterPath?: string;
  linkedActivityId?: string;
  linkedActivityName?: string;
  status: DiffStatus;
  ruleDiffs: MappingRuleDiff[];
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  unchangedCount: number;
  lookupChanges: string[];
  staticAnalysisDisclaimer: string;
}

export interface SourceLineDiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: {
    type: 'context' | 'added' | 'removed';
    oldLineNumber?: number;
    newLineNumber?: number;
    content: string;
    wordChanges?: { value: string; added?: boolean; removed?: boolean }[];
  }[];
}

export interface FileDiffResult {
  id: string;
  normalizedPath: string;
  beforePath?: string;
  afterPath?: string;
  category: EntryCategory;
  status: 'added' | 'removed' | 'modified' | 'noise-only' | 'unchanged' | 'unsupported';
  beforeHash?: string;
  afterHash?: string;
  beforeContent?: string;
  afterContent?: string;
  normalizedBeforeContent?: string;
  normalizedAfterContent?: string;
  hunks: SourceLineDiffHunk[];
  normalizedHunks: SourceLineDiffHunk[];
  addedLines: number;
  removedLines: number;
  linkedActivityIds: string[];
  ignoredNoise: IgnoredDifferenceRecord[];
  notes?: string;
}

export interface ChangeIntelligenceFinding {
  id: string;
  category:
    | 'orchestration'
    | 'mapping'
    | 'connection'
    | 'schema'
    | 'lookup'
    | 'fault-handling'
    | 'security'
    | 'dependency'
    | 'schedule'
    | 'metadata';
  status: DiffStatus;
  risk: RiskLevel;
  triggeredRules: { code: string; description: string }[];
  title: string;
  whatChanged: string;
  whereChanged: string;
  previousValue?: string;
  currentValue?: string;
  activityId?: string;
  activityName?: string;
  integrationCode: string;
  evidence: SourceEvidence;
  functionalImpact: string;
  migrationConsiderations: string;
  recommendedTests: string[];
}

export interface IntegrationComparisonResult {
  integrationKey: string;
  code: string;
  name: string;
  status: DiffStatus;
  before?: CanonicalIntegration;
  after?: CanonicalIntegration;
  activityDiffs: ActivityDiffItem[];
  mappingDiffs: MappingDiffResult[];
  fileDiffs: FileDiffResult[];
  findings: ChangeIntelligenceFinding[];
  ignoredDifferences: IgnoredDifferenceRecord[];
  summary: {
    addedActivities: number;
    removedActivities: number;
    modifiedActivities: number;
    renamedActivities: number;
    movedActivities: number;
    unchangedActivities: number;
    mappingChanges: number;
    schemaChanges: number;
    connectionChanges: number;
    criticalCount: number;
    highCount: number;
    mediumCount: number;
    lowCount: number;
    noiseFilteredCount: number;
  };
}

export interface ArchiveComparisonResult {
  id: string;
  comparedAt: string;
  compareDurationMs: number;
  beforeArchive: ParsedArchive;
  afterArchive: ParsedArchive;
  rules: ComparisonRulesConfig;
  verdict:
    | 'identical'
    | 'noise-only'
    | 'changed'
    | 'analyzed-with-limitations';
  verdictExplanation: string;
  integrationComparisons: IntegrationComparisonResult[];
  archiveFileDiffs: FileDiffResult[];
  connectionDiffs: {
    id: string;
    name: string;
    status: DiffStatus;
    before?: CanonicalConnection;
    after?: CanonicalConnection;
    changes: PropertyChange[];
    risk: RiskLevel;
  }[];
  lookupDiffs: {
    name: string;
    status: DiffStatus;
    addedRows: number;
    removedRows: number;
    modifiedRows: number;
    before?: CanonicalLookup;
    after?: CanonicalLookup;
  }[];
  libraryDiffs: {
    name: string;
    status: DiffStatus;
    addedFunctions: string[];
    removedFunctions: string[];
  }[];
  allFindings: ChangeIntelligenceFinding[];
  allIgnoredDifferences: IgnoredDifferenceRecord[];
  unsupportedLimitations: string[];
}

// ============================================================================
// Dependency & Impact Graph Model
// ============================================================================

export type DependencyNodeKind =
  | 'integration'
  | 'connection'
  | 'lookup'
  | 'schema'
  | 'library'
  | 'child-integration'
  | 'endpoint';

export interface DependencyNode {
  id: string;
  label: string;
  kind: DependencyNodeKind;
  subLabel?: string;
  changeStatus?: DiffStatus;
  impacted?: boolean;
  metadata: Record<string, string>;
}

export interface DependencyEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  confidence: 'confirmed' | 'inferred';
  evidence: string;
}

export interface DependencyGraphModel {
  nodes: DependencyNode[];
  edges: DependencyEdge[];
  blastRadiusByNodeId: Record<string, string[]>;
}
