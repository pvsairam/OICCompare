import React from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bell,
  Boxes,
  Clock,
  Code2,
  CornerDownRight,
  Database,
  FileArchive,
  GitBranch,
  GitFork,
  Layers,
  OctagonX,
  Repeat,
  Send,
  ShieldAlert,
  Shuffle,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react';
import type { ActivityKind } from '../../engine/model/canonical';

interface Props {
  kind: ActivityKind;
  size?: number;
  className?: string;
}

export const OicActivityIcon: React.FC<Props> = ({ kind, size = 15, className = '' }) => {
  switch (kind) {
    case 'trigger':
      return <ArrowDownToLine size={size} className={className} />;
    case 'invoke':
      return <Send size={size} className={className} />;
    case 'map':
      return <Shuffle size={size} className={className} />;
    case 'assign':
    case 'stitch':
      return <SlidersHorizontal size={size} className={className} />;
    case 'switch':
      return <GitFork size={size} className={className} />;
    case 'case':
    case 'otherwise':
      return <CornerDownRight size={size} className={className} />;
    case 'forEach':
    case 'while':
      return <Repeat size={size} className={className} />;
    case 'parallel':
    case 'branch':
      return <GitBranch size={size} className={className} />;
    case 'try':
    case 'scope':
      return <Boxes size={size} className={className} />;
    case 'catch':
    case 'catchAll':
      return <ShieldAlert size={size} className={className} />;
    case 'throw':
    case 'rethrow':
      return <AlertOctagon size={size} className={className} />;
    case 'stageFile':
      return <FileArchive size={size} className={className} />;
    case 'logger':
      return <Activity size={size} className={className} />;
    case 'notification':
      return <Bell size={size} className={className} />;
    case 'wait':
      return <Clock size={size} className={className} />;
    case 'callIntegration':
      return <Workflow size={size} className={className} />;
    case 'jsCall':
      return <Code2 size={size} className={className} />;
    case 'return':
      return <ArrowUpFromLine size={size} className={className} />;
    case 'stop':
      return <OctagonX size={size} className={className} />;
    default:
      return <Layers size={size} className={className} />;
  }
};

export function getActivityKindLabel(kind: ActivityKind): string {
  const map: Record<ActivityKind, string> = {
    trigger: 'TRIGGER',
    invoke: 'INVOKE',
    map: 'XSLT MAP',
    assign: 'ASSIGN',
    stitch: 'DATA STITCH',
    switch: 'SWITCH',
    case: 'ROUTE',
    otherwise: 'OTHERWISE',
    forEach: 'FOR EACH',
    while: 'WHILE LOOP',
    scope: 'SCOPE',
    try: 'TRY SCOPE',
    parallel: 'PARALLEL',
    branch: 'LANE',
    catch: 'FAULT CATCH',
    catchAll: 'CATCH ALL',
    stageFile: 'STAGE FILE',
    logger: 'LOGGER',
    notification: 'NOTIFY',
    wait: 'WAIT',
    throw: 'THROW FAULT',
    rethrow: 'RETHROW',
    stop: 'STOP',
    return: 'REPLY',
    callIntegration: 'CHILD FLOW',
    jsCall: 'JS FUNCTION',
    unknown: 'ACTIVITY',
  };
  return map[kind] || 'ACTIVITY';
}

export const AdapterBadgeIcon: React.FC<{ adapterType?: string; size?: number }> = ({
  adapterType = '',
  size = 12,
}) => {
  const lower = adapterType.toLowerCase();
  if (lower.includes('atp') || lower.includes('db') || lower.includes('database')) {
    return <Database size={size} />;
  }
  if (lower.includes('ftp') || lower.includes('file')) {
    return <FileArchive size={size} />;
  }
  return <Send size={size} />;
};
