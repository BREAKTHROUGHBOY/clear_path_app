import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import type {
  CoordinationConnectionClient,
  CoordinationDirectoryParticipant,
  CoordinationScopeKey,
  WorkspaceRoleTag,
} from '../types';
import { AuthModal } from './AuthModal';
import {
  Check,
  Link2,
  Lock,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';

interface ConnectionsManagerPanelProps {
  activeWorkspace: WorkspaceRoleTag;
  onStartDirectChat?: (peerId: string) => void;
}

const SCOPE_LABELS: Array<{ key: CoordinationScopeKey; label: string; desc: string }> = [
  { key: 'direct_messages', label: 'Direct Messages', desc: 'Private 1-to-1 ClearPath Connect messages' },
  { key: 'shared_goals', label: 'Shared Goals', desc: 'Agreed goals inside shared coordination spaces' },
  { key: 'followup_schedule', label: 'Follow-Up Schedule', desc: 'Check-in dates and shared reminders' },
  { key: 'assigned_tasks', label: 'Assigned Tasks', desc: 'Action tasks shared across your circle' },
  { key: 'approved_updates', label: 'Approved Updates', desc: 'Summaries you choose to share' },
  { key: 'progress_summaries', label: 'Progress Summaries', desc: 'High-level milestone notes' },
  { key: 'community_contributions', label: 'Selected Contributions', desc: 'Feedback or needs you target to them' },
  { key: 'programme_coordination', label: 'Programme Coordination', desc: 'Shared campus or district initiatives' },
];

const WORKSPACE_LABELS: Record<WorkspaceRoleTag, string> = {
  personal: 'Recover & Rebuild',
  supporter: 'Supporter',
  learner: 'Learner',
  community: 'Community Builder',
  therapist: 'Therapist',
};

const ALLOWED_TARGETS_BY_WORKSPACE: Record<WorkspaceRoleTag, WorkspaceRoleTag[]> = {
  personal: ['therapist', 'supporter', 'community'],
  supporter: ['personal', 'therapist', 'community'],
  learner: ['community'],
  community: ['personal', 'supporter', 'learner', 'therapist'],
  therapist: ['personal', 'supporter', 'community'],
};

export const ConnectionsManagerPanel: React.FC<ConnectionsManagerPanelProps> = ({
  activeWorkspace,
  onStartDirectChat,
}) => {
  const { serverAuthToken, serverAuthUser, realtimeTick, language } = useApp();
  const [connections, setConnections] = useState<CoordinationConnectionClient[]>([]);
  const [directory, setDirectory] = useState<CoordinationDirectoryParticipant[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [workspaceFilter, setWorkspaceFilter] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Request composer modal/inline drawer
  const [selectedRecipient, setSelectedRecipient] = useState<CoordinationDirectoryParticipant | null>(null);
  const [requestPurpose, setRequestPurpose] = useState('');
  const [requestedScopes, setRequestedScopes] = useState<CoordinationScopeKey[]>([
    'direct_messages',
    'shared_goals',
    'approved_updates',
  ]);
  const [submitting, setSubmitting] = useState(false);

  // Scope editing
  const [editingScopesFor, setEditingScopesFor] = useState<string | null>(null);
  const [draftScopes, setDraftScopes] = useState<CoordinationScopeKey[]>([]);

  const loadData = useCallback(async () => {
    if (!serverAuthToken) return;
    setLoading(true);
    try {
      const [connRes, dirRes] = await Promise.all([
        fetch('/api/coordination/connections', {
          headers: { Authorization: `Bearer ${serverAuthToken}` },
        }),
        fetch(
          `/api/coordination/directory?workspace=${encodeURIComponent(workspaceFilter)}&q=${encodeURIComponent(searchQ)}`,
          { headers: { Authorization: `Bearer ${serverAuthToken}` } }
        ),
      ]);
      if (connRes.ok) {
        const d = await connRes.json();
        setConnections(d.connections || []);
      }
      if (dirRes.ok) {
        const d = await dirRes.json();
        setDirectory(d.participants || []);
      }
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
    }
  }, [serverAuthToken, workspaceFilter, searchQ]);

  useEffect(() => {
    loadData();
  }, [loadData, realtimeTick]);

  const allowedTargets = ALLOWED_TARGETS_BY_WORKSPACE[activeWorkspace] || [];
  const filteredDirectory = directory.filter(
    p =>
      allowedTargets.includes(p.workspaceRole) &&
      !connections.some(
        c =>
          (c.status === 'accepted' || c.status === 'pending') &&
          (c.requesterId === p.id || c.recipientId === p.id)
      )
  );

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecipient || !serverAuthToken) return;
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await fetch('/api/coordination/connections/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverAuthToken}`,
        },
        body: JSON.stringify({
          recipientId: selectedRecipient.id,
          requesterWorkspace: activeWorkspace,
          recipientWorkspace: selectedRecipient.workspaceRole,
          purpose: requestPurpose.trim(),
          requestedScopes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not send connection request.');
      } else {
        setInfoMsg(`Connection request sent to ${selectedRecipient.name}.`);
        setSelectedRecipient(null);
        setRequestPurpose('');
        await loadData();
      }
    } catch {
      setErrorMsg('Network error while sending connection request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespond = async (connId: string, decision: 'accept' | 'reject') => {
    if (!serverAuthToken) return;
    setErrorMsg(null);
    const res = await fetch(`/api/coordination/connections/${connId}/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({ decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Failed to update connection request.');
    } else {
      setInfoMsg(decision === 'accept' ? 'Connection approved.' : 'Connection declined.');
      await loadData();
    }
  };

  const handleSaveScopes = async (connId: string) => {
    if (!serverAuthToken) return;
    setErrorMsg(null);
    const res = await fetch(`/api/coordination/connections/${connId}/scopes`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({ sharedScopes: draftScopes }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Could not update sharing permissions.');
    } else {
      setEditingScopesFor(null);
      setInfoMsg('Sharing permissions updated.');
      await loadData();
    }
  };

  const handleRevoke = async (connId: string) => {
    if (!serverAuthToken) return;
    setErrorMsg(null);
    const res = await fetch(`/api/coordination/connections/${connId}/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({ reason: 'Revoked via Connections Manager' }),
    });
    if (res.ok) {
      setInfoMsg('Connection revoked. Access and future messages are stopped.');
      await loadData();
    }
  };

  if (!serverAuthToken || !serverAuthUser) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h3 className="text-base font-bold text-slate-900">
            {language === 'ml' ? 'കണക്ഷനുകൾക്കായി സൈൻ ഇൻ ചെയ്യുക' : 'Sign In to Connect Safely'}
          </h3>
          <p className="text-sm text-slate-600">
            Every connection requires explicit consent and account verification so your information stays private and under your control.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
        >
          Sign In or Create Free Account
        </button>
        <AuthModal isOpen={authModalOpen} defaultMode="signup" onClose={() => setAuthModalOpen(false)} />
      </div>
    );
  }

  const incomingPending = connections.filter(
    c => c.status === 'pending' && c.recipientId === serverAuthUser.id
  );
  const outgoingPending = connections.filter(
    c => c.status === 'pending' && c.requesterId === serverAuthUser.id
  );
  const activeConnections = connections.filter(c => c.status === 'accepted');

  return (
    <div className="space-y-6">
      {/* Clear Boundary Notice */}
      <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
        <div className="text-sm text-slate-700 space-y-1">
          <p className="font-semibold text-slate-900">
            Consent-First Connections ({WORKSPACE_LABELS[activeWorkspace]})
          </p>
          <p className="text-xs sm:text-sm text-slate-600">
            No one can view your logs or message you without approval. You can inspect permissions or revoke any connection in one tap.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {infoMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span>{infoMsg}</span>
          <button type="button" onClick={() => setInfoMsg(null)} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Incoming Pending Requests */}
      {incomingPending.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            Waiting for Your Approval ({incomingPending.length})
          </h3>
          <div className="space-y-3">
            {incomingPending.map(conn => (
              <div
                key={conn.id}
                className="bg-white rounded-2xl border border-amber-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="font-bold text-slate-900 text-sm">{conn.requesterName}</div>
                  <div className="text-xs text-slate-500">
                    {WORKSPACE_LABELS[conn.requesterWorkspace]} · Purpose: {conn.purpose}
                  </div>
                  <div className="text-xs text-slate-600">
                    Requested access: {conn.requestedScopes.map(s => SCOPE_LABELS.find(x => x.key === s)?.label || s).join(', ')}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRespond(conn.id, 'accept')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-4 h-4" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(conn.id, 'reject')}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Approved Connections */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Active Connections ({activeConnections.length})
          </h3>
          {outgoingPending.length > 0 && (
            <span className="text-xs text-slate-500 tabular-nums">
              {outgoingPending.length} sent request(s) waiting
            </span>
          )}
        </div>

        {activeConnections.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-sm text-slate-600">
            No active connections yet. Search below to connect with an approved therapist, supporter, or community coordinator.
          </div>
        ) : (
          <div className="space-y-3">
            {activeConnections.map(conn => {
              const isRequester = conn.requesterId === serverAuthUser.id;
              const peerId = isRequester ? conn.recipientId : conn.requesterId;
              const peerName = isRequester ? conn.recipientName : conn.requesterName;
              const peerWorkspace = isRequester ? conn.recipientWorkspace : conn.requesterWorkspace;
              const isLegacy = conn.id.startsWith('legacy-');
              const recoverInvolved =
                conn.requesterWorkspace === 'personal' || conn.recipientWorkspace === 'personal';
              const canEditScopes =
                !isLegacy &&
                (!recoverInvolved ||
                  (conn.requesterWorkspace === 'personal' && isRequester) ||
                  (conn.recipientWorkspace === 'personal' && !isRequester));

              return (
                <div
                  key={conn.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <UserCheck className="w-4 h-4 text-teal-700 shrink-0" />
                        <span className="font-bold text-slate-900 text-sm">{peerName}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {WORKSPACE_LABELS[peerWorkspace]} · {conn.purpose}
                      </div>
                      <div className="text-xs text-slate-600">
                        Shared: {conn.sharedScopes.map(s => SCOPE_LABELS.find(x => x.key === s)?.label || s).join(', ')}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onStartDirectChat && conn.sharedScopes.includes('direct_messages') && (
                        <button
                          type="button"
                          onClick={() => onStartDirectChat(peerId)}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Open Chat
                        </button>
                      )}
                      {canEditScopes && (
                        <button
                          type="button"
                          onClick={() => {
                            if (editingScopesFor === conn.id) {
                              setEditingScopesFor(null);
                            } else {
                              setEditingScopesFor(conn.id);
                              setDraftScopes([...conn.sharedScopes]);
                            }
                          }}
                          className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Permissions</span>
                        </button>
                      )}
                      {!isLegacy && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(conn.id)}
                          className="min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>

                  {editingScopesFor === conn.id && (
                    <div className="pt-3 border-t border-slate-100 space-y-3">
                      <p className="text-xs font-semibold text-slate-700">
                        Choose what {peerName} can access:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {SCOPE_LABELS.map(item => {
                          const checked = draftScopes.includes(item.key);
                          return (
                            <label
                              key={item.key}
                              className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setDraftScopes(prev =>
                                    prev.includes(item.key)
                                      ? prev.filter(x => x !== item.key)
                                      : [...prev, item.key]
                                  )
                                }
                                className="mt-0.5"
                              />
                              <div>
                                <div className="font-semibold text-slate-900">{item.label}</div>
                                <div className="text-slate-500">{item.desc}</div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingScopesFor(null)}
                          className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveScopes(conn.id)}
                          className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Save Permissions
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Find & Connect Directory */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Find Someone to Connect With</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Showing authorized roles compatible with {WORKSPACE_LABELS[activeWorkspace]}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={workspaceFilter}
              onChange={e => setWorkspaceFilter(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Allowed Roles</option>
              {allowedTargets.map(r => (
                <option key={r} value={r}>
                  {WORKSPACE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQ}
            onChange={e => setSearchQ(e.target.value)}
            placeholder="Search by name, username, district, or specialization..."
            className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </div>

        {selectedRecipient && (
          <form
            onSubmit={handleSendRequest}
            className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-indigo-950">
                Connect with {selectedRecipient.name} ({WORKSPACE_LABELS[selectedRecipient.workspaceRole]})
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecipient(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Why are you connecting? (Required)
              </label>
              <input
                type="text"
                required
                minLength={4}
                value={requestPurpose}
                onChange={e => setRequestPurpose(e.target.value)}
                placeholder="Example: Weekly check-in support, or district youth workshop coordination"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-3 text-xs">
              {SCOPE_LABELS.slice(0, 5).map(s => (
                <label key={s.key} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={requestedScopes.includes(s.key)}
                    onChange={() =>
                      setRequestedScopes(prev =>
                        prev.includes(s.key) ? prev.filter(x => x !== s.key) : [...prev, s.key]
                      )
                    }
                  />
                  <span>{s.label}</span>
                </label>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Link2 className="w-4 h-4" />
                <span>{submitting ? 'Sending...' : 'Send Consent Request'}</span>
              </button>
            </div>
          </form>
        )}

        {loading && filteredDirectory.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">Loading directory...</div>
        ) : filteredDirectory.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            No matching new participants found right now.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredDirectory.slice(0, 12).map(p => (
              <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">{p.name}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {WORKSPACE_LABELS[p.workspaceRole]}
                    {p.district ? ` · ${p.district}` : ''}
                    {p.specialization ? ` · ${p.specialization}` : ''}
                    {p.institution ? ` · ${p.institution}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRecipient(p);
                    setErrorMsg(null);
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Request</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
