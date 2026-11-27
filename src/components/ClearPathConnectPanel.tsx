import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import type {
  ConnectAttachmentClient,
  ConnectMessageClient,
  ConnectThreadClient,
  CoordinationConnectionClient,
  WorkspaceRoleTag,
} from '../types';
import { AuthModal } from './AuthModal';
import {
  Archive,
  BellOff,
  Check,
  CheckCheck,
  FileText,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';

interface ClearPathConnectPanelProps {
  activeWorkspace: WorkspaceRoleTag;
  initialPeerId?: string | null;
  onManageConnections?: () => void;
}

export const ClearPathConnectPanel: React.FC<ClearPathConnectPanelProps> = ({
  activeWorkspace,
  initialPeerId,
  onManageConnections,
}) => {
  const { serverAuthToken, serverAuthUser, realtimeTick, refreshConnectUnreadCount } = useApp();
  const [threads, setThreads] = useState<ConnectThreadClient[]>([]);
  const [connections, setConnections] = useState<CoordinationConnectionClient[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConnectMessageClient[]>([]);
  const [messageSearchQ, setMessageSearchQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [spaceTab, setSpaceTab] = useState<'chat' | 'goals' | 'schedule' | 'tasks' | 'updates'>('chat');

  const [draftText, setDraftText] = useState('');
  const [draftAttachment, setDraftAttachment] = useState<ConnectAttachmentClient | null>(null);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // New Direct or Shared Space Modals
  const [creatingSpace, setCreatingSpace] = useState(false);
  const [spaceTitle, setSpaceTitle] = useState('');
  const [spaceDesc, setSpaceDesc] = useState('');
  const [spaceMemberIds, setSpaceMemberIds] = useState<string[]>([]);

  // Shared space item drafts
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newSchedTitle, setNewSchedTitle] = useState('');
  const [newSchedDate, setNewSchedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newUpdateText, setNewUpdateText] = useState('');
  const [newSummaryText, setNewSummaryText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadThreads = useCallback(async () => {
    if (!serverAuthToken) return;
    try {
      const [tRes, cRes] = await Promise.all([
        fetch('/api/connect/threads', {
          headers: { Authorization: `Bearer ${serverAuthToken}` },
        }),
        fetch('/api/coordination/connections', {
          headers: { Authorization: `Bearer ${serverAuthToken}` },
        }),
      ]);
      if (tRes.ok) {
        const d = await tRes.json();
        const list: ConnectThreadClient[] = d.threads || [];
        setThreads(list);
        if (!selectedThreadId && list.length > 0) {
          setSelectedThreadId(list[0].id);
        }
      }
      if (cRes.ok) {
        const d = await cRes.json();
        setConnections((d.connections || []).filter((c: CoordinationConnectionClient) => c.status === 'accepted'));
      }
    } catch {
      // ignore offline
    }
  }, [serverAuthToken, selectedThreadId]);

  const loadMessages = useCallback(async () => {
    if (!serverAuthToken || !selectedThreadId) {
      setMessages([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/connect/threads/${selectedThreadId}/messages?q=${encodeURIComponent(messageSearchQ)}`,
        { headers: { Authorization: `Bearer ${serverAuthToken}` } }
      );
      if (res.ok) {
        const d = await res.json();
        setMessages(d.messages || []);
        if (d.thread) {
          setThreads(prev => prev.map(t => (t.id === d.thread.id ? { ...t, ...d.thread, unreadCount: 0 } : t)));
        }
        refreshConnectUnreadCount();
      }
    } catch {
      // ignore offline
    }
  }, [serverAuthToken, selectedThreadId, messageSearchQ, refreshConnectUnreadCount]);

  useEffect(() => {
    loadThreads();
  }, [loadThreads, realtimeTick]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages, realtimeTick]);

  const openOrStartDirectChat = useCallback(
    async (peerId: string) => {
      if (!serverAuthToken) return;
      setErrorMsg(null);
      const res = await fetch('/api/connect/threads/direct', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverAuthToken}`,
        },
        body: JSON.stringify({ peerId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not start direct chat.');
      } else if (data.thread) {
        setSelectedThreadId(data.thread.id);
        setSpaceTab('chat');
        await loadThreads();
      }
    },
    [serverAuthToken, loadThreads]
  );

  useEffect(() => {
    if (initialPeerId && serverAuthToken) {
      openOrStartDirectChat(initialPeerId);
    }
  }, [initialPeerId, serverAuthToken, openOrStartDirectChat]);

  const activeThread = useMemo(
    () => threads.find(t => t.id === selectedThreadId) || null,
    [threads, selectedThreadId]
  );

  const visibleThreads = useMemo(() => {
    if (!serverAuthUser) return threads;
    return threads.filter(t => {
      const archived = Boolean(t.controlsByUser?.[serverAuthUser.id]?.archived);
      return showArchived ? archived : !archived;
    });
  }, [threads, serverAuthUser, showArchived]);

  const getThreadDisplayName = (thread: ConnectThreadClient) => {
    if (thread.threadType === 'shared_space') return thread.title || 'Shared Coordination Space';
    if (!serverAuthUser) return 'Direct Message';
    const peerId = thread.participantIds.find(id => id !== serverAuthUser.id);
    if (peerId && thread.participantMeta?.[peerId]) {
      return thread.participantMeta[peerId].name;
    }
    return 'Direct Conversation';
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 340 * 1024) {
      setErrorMsg('Please select a file smaller than 340 KB.');
      return;
    }
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain'];
    if (!allowed.includes(file.type)) {
      setErrorMsg('Allowed attachment types: PNG, JPG, WEBP, PDF, or TXT.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setDraftAttachment({
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        dataUrl: typeof reader.result === 'string' ? reader.result : undefined,
      });
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverAuthToken || !activeThread) return;
    if (!draftText.trim() && !draftAttachment) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/connect/threads/${activeThread.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverAuthToken}`,
        },
        body: JSON.stringify({
          text: draftText.trim(),
          attachment: draftAttachment || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Message could not be sent.');
      } else {
        setDraftText('');
        setDraftAttachment(null);
        await loadMessages();
        await loadThreads();
      }
    } catch {
      setErrorMsg('Network error sending message.');
    } finally {
      setSending(false);
    }
  };

  const handleCreateSharedSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverAuthToken) return;
    setErrorMsg(null);
    const res = await fetch('/api/connect/threads/shared-space', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({
        title: spaceTitle.trim(),
        description: spaceDesc.trim() || undefined,
        participantIds: spaceMemberIds,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Could not create shared space.');
    } else if (data.thread) {
      setCreatingSpace(false);
      setSpaceTitle('');
      setSpaceDesc('');
      setSpaceMemberIds([]);
      setSelectedThreadId(data.thread.id);
      setSpaceTab('goals');
      await loadThreads();
    }
  };

  const toggleThreadControl = async (field: 'muted' | 'archived' | 'allowAttachments', value: boolean) => {
    if (!serverAuthToken || !activeThread) return;
    await fetch(`/api/connect/threads/${activeThread.id}/controls`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({ [field]: value }),
    });
    await loadThreads();
  };

  const addSpaceItem = async (section: string, payload: Record<string, unknown>, reset: () => void) => {
    if (!serverAuthToken || !activeThread) return;
    const res = await fetch(`/api/connect/threads/${activeThread.id}/space-items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({ section, ...payload }),
    });
    if (res.ok) {
      reset();
      await loadMessages();
      await loadThreads();
    }
  };

  const toggleSpaceItem = async (section: string, itemId: string, payload: Record<string, unknown>) => {
    if (!serverAuthToken || !activeThread) return;
    const res = await fetch(`/api/connect/threads/${activeThread.id}/space-items`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({ section, itemId, ...payload }),
    });
    if (res.ok) {
      await loadMessages();
      await loadThreads();
    }
  };

  if (!serverAuthToken || !serverAuthUser) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h3 className="text-base font-bold text-slate-900">Sign In for ClearPath Connect</h3>
          <p className="text-sm text-slate-600">
            Message connected therapists, supporters, or community organizers in real time with full consent controls.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-semibold cursor-pointer"
        >
          Sign In to Continue
        </button>
        <AuthModal isOpen={authModalOpen} defaultMode="signup" onClose={() => setAuthModalOpen(false)} />
      </div>
    );
  }

  const myControls = (activeThread && activeThread.controlsByUser?.[serverAuthUser.id]) || {};
  const uniquePeers = connections.map(conn => {
    const isReq = conn.requesterId === serverAuthUser.id;
    return {
      peerId: isReq ? conn.recipientId : conn.requesterId,
      peerName: isReq ? conn.recipientName : conn.requesterName,
      peerWorkspace: isReq ? conn.recipientWorkspace : conn.requesterWorkspace,
      canDirectMessage: conn.sharedScopes.includes('direct_messages'),
    };
  });

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
        {/* Left Sidebar: Threads & Quick Start */}
        <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
          <div className="p-4 border-b border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Messages &amp; Spaces</h3>
              <button
                type="button"
                onClick={() => setCreatingSpace(v => !v)}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Space</span>
              </button>
            </div>

            {uniquePeers.filter(p => p.canDirectMessage).length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {uniquePeers
                  .filter(p => p.canDirectMessage)
                  .map(p => (
                    <button
                      key={p.peerId}
                      type="button"
                      onClick={() => openOrStartDirectChat(p.peerId)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {p.peerName}
                    </button>
                  ))}
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setShowArchived(v => !v)}
                className="text-slate-500 hover:text-slate-900 font-medium cursor-pointer"
              >
                {showArchived ? 'Active' : 'Archived'}
              </button>
              {onManageConnections && (
                <button
                  type="button"
                  onClick={onManageConnections}
                  className="text-indigo-700 hover:underline font-semibold cursor-pointer"
                >
                  Connections
                </button>
              )}
            </div>
          </div>

          {creatingSpace && (
            <form onSubmit={handleCreateSharedSpace} className="p-4 bg-slate-50 border-b border-slate-200 space-y-2.5">
              <div className="text-xs font-bold text-slate-900">New Shared Coordination Space</div>
              <input
                type="text"
                required
                minLength={3}
                value={spaceTitle}
                onChange={e => setSpaceTitle(e.target.value)}
                placeholder="Space title (e.g., Care Support Circle)"
                className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
              />
              <input
                type="text"
                value={spaceDesc}
                onChange={e => setSpaceDesc(e.target.value)}
                placeholder="Purpose (optional)"
                className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
              />
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {uniquePeers.length === 0 ? (
                  <p className="text-xs text-slate-500">Approve at least 1 connection first.</p>
                ) : (
                  uniquePeers.map(p => (
                    <label key={p.peerId} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spaceMemberIds.includes(p.peerId)}
                        onChange={() =>
                          setSpaceMemberIds(prev =>
                            prev.includes(p.peerId) ? prev.filter(x => x !== p.peerId) : [...prev, p.peerId]
                          )
                        }
                      />
                      <span>
                        {p.peerName} ({p.peerWorkspace})
                      </span>
                    </label>
                  ))
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreatingSpace(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Create
                </button>
              </div>
            </form>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {visibleThreads.length === 0 ? (
              <div className="p-6 text-center space-y-2 text-xs text-slate-500">
                <p>No conversations here yet.</p>
                {onManageConnections && (
                  <button
                    type="button"
                    onClick={onManageConnections}
                    className="text-indigo-700 font-semibold hover:underline cursor-pointer"
                  >
                    Connect with a participant first
                  </button>
                )}
              </div>
            ) : (
              visibleThreads.map(t => {
                const active = t.id === selectedThreadId;
                const muted = Boolean(t.controlsByUser?.[serverAuthUser.id]?.muted);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelectedThreadId(t.id);
                      setSpaceTab('chat');
                    }}
                    className={`w-full p-3.5 text-left transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                      active ? 'bg-indigo-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {t.threadType === 'shared_space' ? (
                          <Users className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        ) : (
                          <MessageSquare className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                        )}
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {getThreadDisplayName(t)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {t.lastMessage?.text || (t.threadType === 'shared_space' ? 'Shared space open' : 'Start conversation')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {muted && <BellOff className="w-3.5 h-3.5 text-slate-400" />}
                      {(t.unreadCount || 0) > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-indigo-700 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                          {t.unreadCount}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Workspace: Active Conversation / Shared Coordination Space */}
        <section className="lg:col-span-8 flex flex-col">
          {!activeThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <ShieldCheck className="w-10 h-10 text-teal-700" />
              <div className="space-y-1 max-w-sm">
                <h4 className="text-base font-bold text-slate-900">Private Chats &amp; Shared Spaces</h4>
                <p className="text-sm text-slate-600">
                  Choose a conversation on the left, or start a chat from one of your approved connections.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {getThreadDisplayName(activeThread)}
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {activeThread.threadType === 'shared_space'
                      ? `Shared Coordination Space · ${activeThread.participantIds.length} members`
                      : `Private Direct Conversation · ${activeWorkspace}`}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleThreadControl('muted', !myControls.muted)}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                      myControls.muted
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <BellOff className="w-3.5 h-3.5" />
                    <span>{myControls.muted ? 'Muted' : 'Mute'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleThreadControl('archived', !myControls.archived)}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>{myControls.archived ? 'Unarchive' : 'Archive'}</span>
                  </button>
                </div>
              </div>

              {/* Shared Space Section Tabs (Strictly separated from private direct chats) */}
              {activeThread.threadType === 'shared_space' && (
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
                  {[
                    { id: 'chat' as const, label: 'Space Chat' },
                    { id: 'goals' as const, label: `Goals (${activeThread.sharedGoals.length})` },
                    { id: 'schedule' as const, label: `Follow-Ups (${activeThread.followUpSchedules.length})` },
                    { id: 'tasks' as const, label: `Tasks (${activeThread.assignedTasks.length})` },
                    { id: 'updates' as const, label: `Updates & Progress (${activeThread.approvedUpdates.length + activeThread.progressSummaries.length})` },
                  ].map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSpaceTab(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        spaceTab === tab.id
                          ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Chat View */}
              {(activeThread.threadType === 'direct' || spaceTab === 'chat') && (
                <div className="flex-1 flex flex-col min-h-[360px]">
                  <div className="px-4 py-2 border-b border-slate-100 flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={messageSearchQ}
                      onChange={e => setMessageSearchQ(e.target.value)}
                      placeholder="Search messages in this conversation..."
                      className="w-full text-xs bg-transparent focus:outline-none text-slate-700"
                    />
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 max-h-[380px]">
                    {messages.length === 0 ? (
                      <div className="text-center text-xs text-slate-500 py-8">
                        No messages yet. Say hello below whenever you are ready.
                      </div>
                    ) : (
                      messages.map(m => {
                        const mine = m.senderId === serverAuthUser.id;
                        const others = activeThread.participantIds.filter(id => id !== serverAuthUser.id);
                        const isReadByPeer = others.some(id => m.readByUserIds.includes(id));
                        return (
                          <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                            <div
                              className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm space-y-1.5 ${
                                mine
                                  ? 'bg-indigo-700 text-white'
                                  : 'bg-white border border-slate-200 text-slate-800'
                              }`}
                            >
                              {!mine && (
                                <div className="text-[11px] font-semibold text-slate-500">
                                  {m.senderName} · {m.senderWorkspace}
                                </div>
                              )}
                              {m.text && <p className="leading-relaxed whitespace-pre-wrap">{m.text}</p>}
                              {m.attachment && (
                                <div
                                  className={`p-2 rounded-xl text-xs flex items-center gap-2 ${
                                    mine ? 'bg-indigo-800 text-indigo-100' : 'bg-slate-50 border border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <FileText className="w-4 h-4 shrink-0" />
                                  {m.attachment.dataUrl ? (
                                    <a
                                      href={m.attachment.dataUrl}
                                      download={m.attachment.name}
                                      className="underline truncate max-w-[200px]"
                                    >
                                      {m.attachment.name}
                                    </a>
                                  ) : (
                                    <span className="truncate">{m.attachment.name}</span>
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                              <span>
                                {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                              {mine && (
                                <span className="inline-flex items-center gap-0.5 text-slate-500" title={isReadByPeer ? 'Read' : 'Delivered'}>
                                  {isReadByPeer ? (
                                    <>
                                      <CheckCheck className="w-3.5 h-3.5 text-teal-600" />
                                      <span>Read</span>
                                    </>
                                  ) : (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Delivered</span>
                                    </>
                                  )}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Message Composer */}
                  <form onSubmit={handleSendMessage} className="p-3 border-t border-slate-200 bg-white space-y-2">
                    {draftAttachment && (
                      <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-100 text-xs text-slate-700">
                        <span className="truncate">Attached: {draftAttachment.name}</span>
                        <button
                          type="button"
                          onClick={() => setDraftAttachment(null)}
                          className="text-rose-700 font-semibold cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp,.pdf,.txt"
                        onChange={handleFilePick}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"
                        title="Attach safe file (PNG, JPG, PDF, TXT <= 340KB)"
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>
                      <input
                        type="text"
                        value={draftText}
                        onChange={e => setDraftText(e.target.value)}
                        placeholder="Write a clear message..."
                        className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                      />
                      <button
                        type="submit"
                        disabled={sending || (!draftText.trim() && !draftAttachment)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Send className="w-4 h-4" />
                        <span>Send</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Shared Space Structured Tabs */}
              {activeThread.threadType === 'shared_space' && spaceTab === 'goals' && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <input
                      type="text"
                      value={newGoalTitle}
                      onChange={e => setNewGoalTitle(e.target.value)}
                      placeholder="Add an agreed shared goal..."
                      className="flex-1 min-w-[180px] min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        newGoalTitle.trim() &&
                        addSpaceItem('shared_goals', { title: newGoalTitle.trim() }, () => setNewGoalTitle(''))
                      }
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Add Goal
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {activeThread.sharedGoals.length === 0 ? (
                      <p className="text-sm text-slate-500 py-4">No shared goals added yet.</p>
                    ) : (
                      activeThread.sharedGoals.map(g => (
                        <div key={g.id} className="py-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{g.title}</div>
                            <div className="text-xs text-slate-500">
                              {g.ownerName || 'Team'} · {g.status}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              toggleSpaceItem('shared_goals', g.id, {
                                status: g.status === 'completed' ? 'active' : 'completed',
                              })
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
                          >
                            {g.status === 'completed' ? 'Reopen' : 'Mark Completed'}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {activeThread.threadType === 'shared_space' && spaceTab === 'schedule' && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newSchedTitle}
                      onChange={e => setNewSchedTitle(e.target.value)}
                      placeholder="Follow-up visit or check-in title..."
                      className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                    <input
                      type="date"
                      value={newSchedDate}
                      onChange={e => setNewSchedDate(e.target.value)}
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        newSchedTitle.trim() &&
                        addSpaceItem(
                          'followup_schedule',
                          { title: newSchedTitle.trim(), date: newSchedDate },
                          () => setNewSchedTitle('')
                        )
                      }
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Schedule
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {activeThread.followUpSchedules.map(s => (
                      <label key={s.id} className="py-3 flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={s.completed}
                          onChange={() =>
                            toggleSpaceItem('followup_schedule', s.id, { completed: !s.completed })
                          }
                        />
                        <div className={s.completed ? 'line-through text-slate-400' : 'text-slate-900'}>
                          <div className="text-sm font-semibold">{s.title}</div>
                          <div className="text-xs text-slate-500 tabular-nums">{s.date}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {activeThread.threadType === 'shared_space' && spaceTab === 'tasks' && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <input
                      type="text"
                      value={newTaskTitle}
                      onChange={e => setNewTaskTitle(e.target.value)}
                      placeholder="Add shared task..."
                      className="flex-1 min-w-[180px] min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        newTaskTitle.trim() &&
                        addSpaceItem('assigned_tasks', { title: newTaskTitle.trim() }, () => setNewTaskTitle(''))
                      }
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Add Task
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {activeThread.assignedTasks.map(t => (
                      <label key={t.id} className="py-3 flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={t.completed}
                          onChange={() =>
                            toggleSpaceItem('assigned_tasks', t.id, { completed: !t.completed })
                          }
                        />
                        <div className={t.completed ? 'line-through text-slate-400' : 'text-slate-900'}>
                          <div className="text-sm font-semibold">{t.title}</div>
                          <div className="text-xs text-slate-500">Assigned: {t.assigneeName || 'Shared'}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {activeThread.threadType === 'shared_space' && spaceTab === 'updates' && (
                <div className="p-4 sm:p-5 space-y-5">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700">Share Approved Update</label>
                    <div className="flex flex-wrap sm:flex-nowrap gap-2">
                      <input
                        type="text"
                        value={newUpdateText}
                        onChange={e => setNewUpdateText(e.target.value)}
                        placeholder="Share a calm progress note with everyone in this space..."
                        className="flex-1 min-w-[180px] min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          newUpdateText.trim() &&
                          addSpaceItem('approved_updates', { summary: newUpdateText.trim() }, () => setNewUpdateText(''))
                        }
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Post Update
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700">Add Progress Summary</label>
                    <div className="flex flex-wrap sm:flex-nowrap gap-2">
                      <input
                        type="text"
                        value={newSummaryText}
                        onChange={e => setNewSummaryText(e.target.value)}
                        placeholder="Short milestone summary..."
                        className="flex-1 min-w-[180px] min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          newSummaryText.trim() &&
                          addSpaceItem('progress_summaries', { summary: newSummaryText.trim() }, () =>
                            setNewSummaryText('')
                          )
                        }
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Save Summary
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 divide-y divide-slate-100">
                    {activeThread.approvedUpdates.map(u => (
                      <div key={u.id} className="pt-3 space-y-1">
                        <div className="text-xs text-slate-500">
                          {u.authorName} ({u.authorWorkspace}) · {u.approvedByRecover ? 'Approved by Recover' : 'Shared Update'}
                        </div>
                        <p className="text-sm text-slate-800">{u.summary}</p>
                      </div>
                    ))}
                    {activeThread.progressSummaries.map(p => (
                      <div key={p.id} className="pt-3 space-y-1">
                        <div className="text-xs text-slate-500">Summary by {p.authorName}</div>
                        <p className="text-sm text-slate-800">{p.summary}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
