import React, { useState } from 'react';
import type { WorkspaceRoleTag } from '../types';
import { ClearPathConnectPanel } from '../components/ClearPathConnectPanel';
import { ConnectionsManagerPanel } from '../components/ConnectionsManagerPanel';
import { CommunityContributionPanel } from '../components/CommunityContributionPanel';
import { Link2, MessageSquare, Share2 } from 'lucide-react';

interface CoordinationConnectViewProps {
  activeWorkspace: WorkspaceRoleTag;
  initialSubTab?: 'connections' | 'connect' | 'contribute';
}

export const CoordinationConnectView: React.FC<CoordinationConnectViewProps> = ({
  activeWorkspace,
  initialSubTab = 'connections',
}) => {
  const [subTab, setSubTab] = useState<'connections' | 'connect' | 'contribute'>(initialSubTab);
  const [pendingChatPeerId, setPendingChatPeerId] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            Connect &amp; Messages
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Real people only. Connect, chat, or disconnect in one tap.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 self-start md:self-auto max-w-full">
          {[
            { id: 'connections' as const, label: 'Connections', Icon: Link2 },
            { id: 'connect' as const, label: 'Messages', Icon: MessageSquare },
            { id: 'contribute' as const, label: 'Contribute', Icon: Share2 },
          ].map(tab => {
            const Icon = tab.Icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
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

      {subTab === 'connections' && (
        <ConnectionsManagerPanel
          activeWorkspace={activeWorkspace}
          onStartDirectChat={peerId => {
            setPendingChatPeerId(peerId);
            setSubTab('connect');
          }}
        />
      )}

      {subTab === 'connect' && (
        <ClearPathConnectPanel
          activeWorkspace={activeWorkspace}
          initialPeerId={pendingChatPeerId}
          onManageConnections={() => setSubTab('connections')}
        />
      )}

      {subTab === 'contribute' && (
        <CommunityContributionPanel activeWorkspace={activeWorkspace} />
      )}
    </div>
  );
};
