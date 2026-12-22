import React, { useMemo, useState } from 'react';
import { Eye, RotateCcw } from 'lucide-react';
import { useSacco } from '../context/SaccoContext';
import { hasPermission, postLedgerCorrection } from '../services/saccoService';
import { computeMemberBalances } from '../utils/ledgerEngine';
import { formatKES, formatShortDate } from '../utils/formatters';

export function MembersDirectoryPage() {
  const { db, activeTenant, activeTenantId, currentUser, scoped, runServiceAction } = useSacco();
  const [selectedMemberId, setSelectedMemberId] = useState<string>(scoped.members[0]?.id || '');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [correctEntryId, setCorrectEntryId] = useState<string | null>(null);
  const [verifierId, setVerifierId] = useState<string>(
    scoped.users.find((u) => u.id !== currentUser.id && u.role_category !== 'MEMBER')?.id || ''
  );
  const [correctionReason, setCorrectionReason] = useState('');

  const canCorrect = hasPermission(db, currentUser, activeTenantId, 'MANAGE_CORRECTIONS');

  const filteredMembers = useMemo(() => {
    if (groupFilter === 'ALL') return scoped.members;
    return scoped.members.filter((m) => m.member_group_id === groupFilter);
  }, [scoped.members, groupFilter]);

  const selectedMember = scoped.members.find((m) => m.id === selectedMemberId) ?? scoped.members[0];

  const memberLedger = useMemo(() => {
    if (!selectedMember) return [];
    return scoped.ledgerEntries
      .filter((e) => e.member_id === selectedMember.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [scoped.ledgerEntries, selectedMember]);

  const handlePostCorrection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctEntryId || !verifierId || !correctionReason.trim()) return;
    const ok = runServiceAction(
      (cur) =>
        postLedgerCorrection(
          cur,
          currentUser,
          activeTenantId,
          verifierId,
          correctEntryId,
          correctionReason
        ),
      'Offsetting correction entries posted to immutable ledger.'
    );
    if (ok) {
      setCorrectEntryId(null);
      setCorrectionReason('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Members Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              SACCO Members &amp; Derived Ledger Balances ({filteredMembers.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every Share Capital, BOSA Deposit, and Loan Receivable balance is dynamically projected from Sum(Credits) - Sum(Debits).
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setGroupFilter('ALL')}
              className={`px-2.5 py-1 rounded-md font-medium ${
                groupFilter === 'ALL'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All Groups
            </button>
            {scoped.memberGroups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGroupFilter(g.id)}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                  groupFilter === g.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {g.name}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4">Member &amp; IDs</th>
                <th className="py-3 px-4">Business</th>
                <th className="py-3 px-4 text-right">Share Capital</th>
                <th className="py-3 px-4 text-right">BOSA Deposits</th>
                <th className="py-3 px-4 text-right">Locked Guarantees</th>
                <th className="py-3 px-4 text-right">Free BOSA</th>
                <th className="py-3 px-4 text-right">Active Loan</th>
                <th className="py-3 px-4 text-right">Monthly Savings / Cap</th>
                <th className="py-3 px-4 text-right">Ledger</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredMembers.map((m) => {
                const grp = scoped.memberGroups.find((g) => g.id === m.member_group_id);
                const bal = computeMemberBalances(
                  scoped.ledgerEntries,
                  scoped.guarantors,
                  activeTenantId,
                  m.id
                );
                const active = selectedMember?.id === m.id;
                return (
                  <tr
                    key={m.id}
                    className={
                      active
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    }
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{m.full_name}</div>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        {m.member_number} · {m.employee_code} · ID {m.national_id}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{grp?.name}</td>
                    <td className="py-3 px-4 text-right font-mono-num">{formatKES(bal.shareCapital)}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">{formatKES(bal.bosaDeposits)}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-amber-700 dark:text-amber-400">
                      {formatKES(bal.lockedGuarantees)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-emerald-700 dark:text-emerald-400">
                      {formatKES(bal.freeBosaDeposits)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num">{formatKES(bal.loanBalance)}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-600 dark:text-slate-400">
                      {formatKES(m.committed_monthly_savings)} / {formatKES(m.max_monthly_deduction)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedMemberId(m.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Ledger Inspector for Selected Member */}
      {selectedMember && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                Immutable Double-Entry Ledger Lines — {selectedMember.full_name} ({selectedMember.employee_code})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                KRA PIN {selectedMember.kra_pin} · Phone {selectedMember.phone} · Next of Kin: {selectedMember.next_of_kin_name} ({selectedMember.next_of_kin_relation})
              </p>
            </div>
          </div>

          {correctEntryId && (
            <form
              onSubmit={handlePostCorrection}
              className="p-4 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 flex flex-wrap items-end gap-3 text-xs"
            >
              <div>
                <label className="block font-medium mb-1" htmlFor="corr-verifier">
                  Supervisory Verifier
                </label>
                <select
                  id="corr-verifier"
                  value={verifierId}
                  onChange={(e) => setVerifierId(e.target.value)}
                  className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800"
                >
                  {scoped.users
                    .filter((u) => u.id !== currentUser.id && u.role_category !== 'MEMBER')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.role_category})
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex-1 min-w-[200px]">
                <label className="block font-medium mb-1" htmlFor="corr-reason">
                  Correction Audit Reason
                </label>
                <input
                  id="corr-reason"
                  type="text"
                  required
                  placeholder="Explicit reason for offsetting reversal entry"
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800"
                />
              </div>
              <button
                type="submit"
                style={{ backgroundColor: activeTenant.primary_color }}
                className="px-3 py-1.5 text-white font-semibold rounded"
              >
                Post Offsetting Entry
              </button>
              <button
                type="button"
                onClick={() => setCorrectEntryId(null)}
                className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded"
              >
                Cancel
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Account</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4">Reference</th>
                  <th className="py-2.5 px-4">Side</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  {canCorrect && <th className="py-2.5 px-4 text-right">Correction</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {memberLedger.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono-num text-slate-600 dark:text-slate-400">
                      {formatShortDate(e.entry_date)}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-[11px] text-slate-700 dark:text-slate-300">
                      {e.account_type}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900 dark:text-slate-100">
                      {e.description}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600 dark:text-slate-400">
                      {e.reference}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-semibold">
                      <span
                        className={
                          e.direction === 'CREDIT'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {e.direction}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                      {formatKES(e.amount)}
                    </td>
                    {canCorrect && (
                      <td className="py-2.5 px-4 text-right">
                        {!e.is_correction && (
                          <button
                            type="button"
                            onClick={() => setCorrectEntryId(e.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>Offset</span>
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
