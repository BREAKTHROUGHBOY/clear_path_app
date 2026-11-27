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
  Lock,
  MessageSquare,
  Search,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';

interface ConnectionsManagerPanelProps {
  activeWorkspace: WorkspaceRoleTag;
  onStartDirectChat?: (peerId: string) => void;
}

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

const SIMPLE_SHARING_GROUPS: Array<{
  id: 'chat' | 'goals' | 'updates';
  label: string;
  scopes: CoordinationScopeKey[];
}> = [
  {
    id: 'chat',
    label: 'Direct Messages',
    scopes: ['direct_messages'],
  },
  {
    id: 'goals',
    label: 'Goals & Follow-Ups',
    scopes: ['shared_goals', 'followup_schedule', 'assigned_tasks'],
  },
  {
    id: 'updates',
    label: 'Progress & Updates',
    scopes: ['approved_updates', 'progress_summaries', 'community_contributions', 'programme_coordination'],
  },
];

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
  const [requestingUserId, setRequestingUserId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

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

  const handleQuickConnect = async (person: CoordinationDirectoryParticipant) => {
    if (!serverAuthToken) return;
    setRequestingUserId(person.id);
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
          recipientId: person.id,
          requesterWorkspace: activeWorkspace,
          recipientWorkspace: person.workspaceRole,
          purpose: `${WORKSPACE_LABELS[activeWorkspace]} connection`,
          requestedScopes: ['direct_messages', 'shared_goals', 'approved_updates'],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not send request.');
      } else {
        setInfoMsg(`Request sent to ${person.name}.`);
        await loadData();
      }
    } catch {
      setErrorMsg('Network error while sending request.');
    } finally {
      setRequestingUserId(null);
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
      setErrorMsg(data.error || 'Could not update request.');
    } else {
      setInfoMsg(decision === 'accept' ? 'Connected.' : 'Request declined.');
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
      setErrorMsg(data.error || 'Could not update sharing.');
    } else {
      setEditingScopesFor(null);
      setInfoMsg('Sharing updated.');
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
      body: JSON.stringify({ reason: 'Disconnected by user' }),
    });
    if (res.ok) {
      setEditingScopesFor(null);
      setInfoMsg('Disconnected.');
      await loadData();
    } else {
      const data = await res.json().catch(() => ({}));
      setErrorMsg(data.error || 'Could not disconnect.');
    }
  };

  if (!serverAuthToken || !serverAuthUser) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
        <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-sm mx-auto">
          <h3 className="text-base font-bold text-slate-900">
            {language === 'ml' ? 'കണക്ഷനുകൾക്കായി സൈൻ ഇൻ ചെയ്യുക' : 'Sign In to Connect'}
          </h3>
          <p className="text-xs text-slate-600">
            Only signed-in people can connect, message, or share updates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold cursor-pointer"
        >
          Sign In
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
    <div className="space-y-5">
      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {infoMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span>{infoMsg}</span>
          <button type="button" onClick={() => setInfoMsg(null)} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Pending Requests (Incoming & Sent) */}
      {(incomingPending.length > 0 || outgoingPending.length > 0) && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">
            Requests ({incomingPending.length + outgoingPending.length})
          </h2>
          <div className="divide-y divide-slate-100">
            {incomingPending.map(conn => (
              <div
                key={conn.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">{conn.requesterName}</div>
                  <div className="text-xs text-slate-500">
                    {WORKSPACE_LABELS[conn.requesterWorkspace]} · Wants to connect
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRespond(conn.id, 'accept')}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(conn.id, 'reject')}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}

            {outgoingPending.map(conn => (
              <div
                key={conn.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">{conn.recipientName}</div>
                  <div className="text-xs text-slate-500">
                    {WORKSPACE_LABELS[conn.recipientWorkspace]} · Waiting for reply
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevoke(conn.id)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer shrink-0"
                >
                  Cancel
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Connected People */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">
          Connected ({activeConnections.length})
        </h2>

        {activeConnections.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            No active connections yet. Choose someone below to connect.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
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
                <div key={conn.id} className="py-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <UserCheck className="w-4 h-4 text-teal-700 shrink-0" />
                        <span className="font-bold text-slate-900 text-sm truncate">{peerName}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {WORKSPACE_LABELS[peerWorkspace]}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {onStartDirectChat && conn.sharedScopes.includes('direct_messages') && (
                        <button
                          type="button"
                          onClick={() => onStartDirectChat(peerId)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Chat</span>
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
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Sharing</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRevoke(conn.id)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold cursor-pointer"
                      >
                        Disconnect
                      </button>
                    </div>
                  </div>

                  {editingScopesFor === conn.id && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                      <div className="font-semibold text-slate-800">
                        Share with {peerName}:
                      </div>
                      <div className="flex flex-wrap gap-3">
                        {SIMPLE_SHARING_GROUPS.map(group => {
                          const enabled = group.scopes.some(s => draftScopes.includes(s));
                          return (
                            <label key={group.id} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-800 font-medium">
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={() => {
                                  setDraftScopes(prev =>
                                    enabled
                                      ? prev.filter(s => !group.scopes.includes(s))
                                      : Array.from(new Set([...prev, ...group.scopes]))
                                  );
                                }}
                              />
                              <span>{group.label}</span>
                            </label>
                          );
                        })}
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingScopesFor(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveScopes(conn.id)}
                          className="px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold cursor-pointer"
                        >
                          Save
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

      {/* Find Real Registered People */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">Find People</h2>
          <div className="flex items-center gap-2">
            <select
              value={workspaceFilter}
              onChange={e => setWorkspaceFilter(e.target.value)}
              className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Roles</option>
              {allowedTargets.map(r => (
                <option key={r} value={r}>
                  {WORKSPACE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQ}
            onChange={e => setSearchQ(e.target.value)}
            placeholder="Search by name or district..."
            className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </div>

        {loading && filteredDirectory.length === 0 ? (
          <div className="text-xs text-slate-500 py-3 text-center">Loading people...</div>
        ) : filteredDirectory.length === 0 ? (
          <div className="text-xs text-slate-500 py-3 text-center">
            No new people available to connect right now.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredDirectory.slice(0, 30).map(p => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">{p.name}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {WORKSPACE_LABELS[p.workspaceRole]}
                    {p.district ? ` · ${p.district}` : ''}
                    {p.specialization ? ` · ${p.specialization}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={requestingUserId === p.id}
                  onClick={() => handleQuickConnect(p)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{requestingUserId === p.id ? 'Sending...' : 'Connect'}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
