import React, { useState } from 'react';
import type { WorkspaceRoleTag } from '../types';
import { ClearPathConnectPanel } from '../components/ClearPathConnectPanel';
import { ConnectionsManagerPanel } from '../components/ConnectionsManagerPanel';
import { CommunityContributionPanel } from '../components/CommunityContributionPanel';
import { Link2, MessageSquare, Share2 } from 'lucide-react';

interface CoordinationConnectViewProps {
  activeWorkspace: WorkspaceRoleTag;
  initialSubTab?: 'connect' | 'connections' | 'contribute';
}

export const CoordinationConnectView: React.FC<CoordinationConnectViewProps> = ({
  activeWorkspace,
  initialSubTab = 'connect',
}) => {
  const [subTab, setSubTab] = useState<'connect' | 'connections' | 'contribute'>(initialSubTab);
  const [pendingChatPeerId, setPendingChatPeerId] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            ClearPath Connect &amp; Coordination
          </h1>
          <p className="text-sm text-slate-600">
            Message approved contacts, collaborate in shared goal spaces, or share community insights under your control.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 self-start md:self-auto overflow-x-auto max-w-full">
          {[
            { id: 'connect' as const, label: 'Chats & Spaces', Icon: MessageSquare },
            { id: 'connections' as const, label: 'Connections', Icon: Link2 },
            { id: 'contribute' as const, label: 'Contribute', Icon: Share2 },
          ].map(tab => {
            const Icon = tab.Icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {subTab === 'connect' && (
        <ClearPathConnectPanel
          activeWorkspace={activeWorkspace}
          initialPeerId={pendingChatPeerId}
          onManageConnections={() => setSubTab('connections')}
        />
      )}

      {subTab === 'connections' && (
        <ConnectionsManagerPanel
          activeWorkspace={activeWorkspace}
          onStartDirectChat={peerId => {
            setPendingChatPeerId(peerId);
            setSubTab('connect');
          }}
        />
      )}

      {subTab === 'contribute' && (
        <CommunityContributionPanel activeWorkspace={activeWorkspace} />
      )}
    </div>
  );
};
