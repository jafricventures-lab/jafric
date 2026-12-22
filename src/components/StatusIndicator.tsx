import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react';

export type IndicatorTone = 'emerald' | 'amber' | 'slate' | 'red';

interface StatusIndicatorProps {
  tone: IndicatorTone;
  label: string;
}

export function StatusIndicator({ tone, label }: StatusIndicatorProps) {
  const styles: Record<IndicatorTone, { text: string; icon: typeof CheckCircle2 }> = {
    emerald: { text: 'text-emerald-800 dark:text-emerald-400', icon: CheckCircle2 },
    amber: { text: 'text-amber-700 dark:text-amber-400', icon: Clock },
    slate: { text: 'text-slate-600 dark:text-slate-400', icon: AlertTriangle },
    red: { text: 'text-red-700 dark:text-red-400', icon: XCircle },
  };

  const { text, icon: Icon } = styles[tone];

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${text}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function SelfApprovalNotice() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
      <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Self-Approval Restricted: Handled by secondary quorum members.</span>
    </span>
  );
}
