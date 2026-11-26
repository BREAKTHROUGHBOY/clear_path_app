import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import type {
  CommunityContributionClient,
  ContributionCategoryType,
  ContributionVisibility,
  CoordinationConnectionClient,
  WorkspaceRoleTag,
} from '../types';
import { AuthModal } from './AuthModal';
import { CheckCircle2, Lock, Send, Shield, Users, X } from 'lucide-react';

interface CommunityContributionPanelProps {
  activeWorkspace: WorkspaceRoleTag;
}

const CONTRIBUTION_TYPES: Array<{ id: ContributionCategoryType; label: string; hint: string }> = [
  { id: 'community_need', label: 'Community Need', hint: 'Missing support, transport, or local help gap' },
  { id: 'question', label: 'Question', hint: 'Ask something clear for community guidance' },
  { id: 'suggestion', label: 'Suggestion', hint: 'Practical improvement you noticed' },
  { id: 'educational_resource', label: 'Educational Resource', hint: 'Helpful guide, workshop sheet, or talk idea' },
  { id: 'professional_insight', label: 'Professional Insight', hint: 'Pattern or clinical wisdom without client names' },
  { id: 'programme_feedback', label: 'Programme Feedback', hint: 'What worked or fell short in a session' },
  { id: 'service_difficulty', label: 'Service-Access Difficulty', hint: 'Waiting times, clinic access, or helpline hurdles' },
  { id: 'improvement_idea', label: 'Improvement Idea', hint: 'Better workflow or user clarity idea' },
  { id: 'initiative_proposal', label: 'Community Initiative Proposal', hint: 'Suggest a campus, hostel, or district drive' },
];

const KERALA_DISTRICTS = [
  'Thiruvananthapuram',
  'Kollam',
  'Pathanamthitta',
  'Alappuzha',
  'Kottayam',
  'Idukki',
  'Ernakulam',
  'Thrissur',
  'Palakkad',
  'Malappuram',
  'Kozhikode',
  'Wayanad',
  'Kannur',
  'Kasaragod',
];

export const CommunityContributionPanel: React.FC<CommunityContributionPanelProps> = ({
  activeWorkspace,
}) => {
  const { serverAuthToken, serverAuthUser, realtimeTick } = useApp();
  const [contributions, setContributions] = useState<CommunityContributionClient[]>([]);
  const [connections, setConnections] = useState<CoordinationConnectionClient[]>([]);
  const [categoryType, setCategoryType] = useState<ContributionCategoryType>('community_need');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [district, setDistrict] = useState('Ernakulam');
  const [verifiedEvidenceRef, setVerifiedEvidenceRef] = useState('');
  const [visibility, setVisibility] = useState<ContributionVisibility>('private');
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const loadItems = useCallback(async () => {
    if (!serverAuthToken) return;
    try {
      const [cRes, connRes] = await Promise.all([
        fetch('/api/contributions', {
          headers: { Authorization: `Bearer ${serverAuthToken}` },
        }),
        fetch('/api/coordination/connections', {
          headers: { Authorization: `Bearer ${serverAuthToken}` },
        }),
      ]);
      if (cRes.ok) {
        const d = await cRes.json();
        setContributions(d.contributions || []);
      }
      if (connRes.ok) {
        const d = await connRes.json();
        setConnections((d.connections || []).filter((c: CoordinationConnectionClient) => c.status === 'accepted'));
      }
    } catch {
      // ignore offline
    }
  }, [serverAuthToken]);

  useEffect(() => {
    loadItems();
  }, [loadItems, realtimeTick]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverAuthToken) return;
    setSubmitting(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/contributions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverAuthToken}`,
        },
        body: JSON.stringify({
          contributorWorkspace: activeWorkspace,
          categoryType,
          title: title.trim(),
          body: body.trim(),
          district,
          visibility,
          selectedRecipientIds: visibility === 'selected_participants' ? selectedRecipientIds : [],
          verifiedEvidenceRef: verifiedEvidenceRef.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not save contribution.');
      } else {
        setTitle('');
        setBody('');
        setVerifiedEvidenceRef('');
        setSelectedRecipientIds([]);
        setStatusMessage(
          visibility === 'community_review'
            ? 'Submitted for community review. AI Signal Intelligence will group it safely with zero personal history.'
            : visibility === 'selected_participants'
              ? 'Shared privately with your chosen connected participants.'
              : 'Saved privately to your own contribution log.'
        );
        await loadItems();
      }
    } catch {
      setErrorMessage('Network error while saving contribution.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!serverAuthToken || !serverAuthUser) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
          <Shield className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h3 className="text-base font-bold text-slate-900">Share Needs, Questions, or Ideas Safely</h3>
          <p className="text-sm text-slate-600">
            Sign in so your privacy choices (Private, Selected People, or Community Review) stay protected.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
        >
          Sign In to Contribute
        </button>
        <AuthModal isOpen={authModalOpen} defaultMode="signup" onClose={() => setAuthModalOpen(false)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900">Share Knowledge or a Local Need</h3>
          <p className="text-xs sm:text-sm text-slate-600">
            Voluntary only. Personal logs and private messages are never published automatically.
          </p>
        </div>

        {errorMessage && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-center justify-between">
            <span>{errorMessage}</span>
            <button type="button" onClick={() => setErrorMessage(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {statusMessage && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center justify-between">
            <span>{statusMessage}</span>
            <button type="button" onClick={() => setStatusMessage(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">What are you sharing?</label>
            <select
              value={categoryType}
              onChange={e => setCategoryType(e.target.value as ContributionCategoryType)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-800"
            >
              {CONTRIBUTION_TYPES.map(t => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 mt-1">
              {CONTRIBUTION_TYPES.find(t => t.id === categoryType)?.hint}
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">District / Area</label>
            <select
              value={district}
              onChange={e => setDistrict(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-800"
            >
              {KERALA_DISTRICTS.map(d => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Short Title</label>
          <input
            type="text"
            required
            minLength={3}
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Example: Need evening youth counselling hours near Aluva"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Details</label>
          <textarea
            rows={3}
            required
            minLength={5}
            value={body}
            onChange={e => setBody(e.target.value)}
            placeholder="Write in plain words what you noticed, asked, or suggest. Avoid sharing private names."
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Optional Reference / Source Link (if any)
          </label>
          <input
            type="text"
            value={verifiedEvidenceRef}
            onChange={e => setVerifiedEvidenceRef(e.target.value)}
            placeholder="Optional: school club report, WHO guide, or verified clinic note"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
          />
        </div>

        {/* 3 Clear Visibility Choices */}
        <div className="space-y-2.5">
          <label className="block text-xs font-semibold text-slate-700">Who can see this?</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                id: 'private' as ContributionVisibility,
                title: '1. Private',
                desc: 'Only visible to you.',
                Icon: Lock,
              },
              {
                id: 'selected_participants' as ContributionVisibility,
                title: '2. Selected People',
                desc: 'Only people you pick.',
                Icon: Users,
              },
              {
                id: 'community_review' as ContributionVisibility,
                title: '3. Community Review',
                desc: 'Helps spot shared local needs safely.',
                Icon: CheckCircle2,
              },
            ].map(opt => {
              const Icon = opt.Icon;
              const active = visibility === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setVisibility(opt.id)}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-teal-50 border-teal-600 text-teal-950'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{opt.title}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {visibility === 'selected_participants' && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="text-xs font-semibold text-slate-700">Select connected participants:</div>
            {connections.length === 0 ? (
              <p className="text-xs text-slate-500">
                No active connections yet. Approve or add a connection first, or pick Private / Community Review.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2.5">
                {connections.map(conn => {
                  const isReq = conn.requesterId === serverAuthUser.id;
                  const peerId = isReq ? conn.recipientId : conn.requesterId;
                  const peerName = isReq ? conn.recipientName : conn.requesterName;
                  const checked = selectedRecipientIds.includes(peerId);
                  return (
                    <label
                      key={conn.id}
                      className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedRecipientIds(prev =>
                            prev.includes(peerId) ? prev.filter(x => x !== peerId) : [...prev, peerId]
                          )
                        }
                      />
                      <span>{peerName}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Saving...' : 'Submit Contribution'}</span>
          </button>
        </div>
      </form>

      {/* Contribution History */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Your &amp; Shared Contributions ({contributions.length})
        </h3>
        {contributions.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-sm text-slate-600">
            Nothing shared yet. Use the form above whenever you want to contribute a need, question, or idea.
          </div>
        ) : (
          <div className="space-y-2.5">
            {contributions.map(item => {
              const catLabel = CONTRIBUTION_TYPES.find(t => t.id === item.categoryType)?.label || item.categoryType;
              const visLabel =
                item.visibility === 'private'
                  ? 'Private'
                  : item.visibility === 'selected_participants'
                    ? 'Selected People'
                    : 'Community Review';
              return (
                <div key={item.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
                  <div className="text-sm font-bold text-slate-900">{item.title}</div>
                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                    <span>{catLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.district}</span>
                    <span aria-hidden="true">·</span>
                    <span>{visLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.resolved ? 'Resolved' : 'Open'}</span>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">{item.body}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
