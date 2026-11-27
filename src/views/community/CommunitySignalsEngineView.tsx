import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type {
  ActionRequestClient,
  ActionRequestStage,
  CommunityContributionClient,
  DiscoveredSignalTopicClient,
} from '../../types';
import { AuthModal } from '../../components/AuthModal';
import {
  AlertCircle,
  ArrowRight,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  GitMerge,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
  X,
} from 'lucide-react';

const STAGE_ORDER: Array<{ id: ActionRequestStage; label: string }> = [
  { id: 'submitted', label: 'Submitted' },
  { id: 'classified', label: 'Classified' },
  { id: 'human_reviewed', label: 'Reviewed' },
  { id: 'action_proposed', label: 'Proposed' },
  { id: 'assigned', label: 'Assigned' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'completed', label: 'Completed' },
  { id: 'outcome_evaluated', label: 'Evaluated' },
];

export const CommunitySignalsEngineView: React.FC = () => {
  const { serverAuthToken, serverAuthUser, realtimeTick } = useApp();
  const [subView, setSubView] = useState<'signals' | 'actions'>('signals');
  const [topics, setTopics] = useState<DiscoveredSignalTopicClient[]>([]);
  const [sourceContribs, setSourceContribs] = useState<CommunityContributionClient[]>([]);
  const [summary, setSummary] = useState({
    activeTopicsCount: 0,
    totalContributions: 0,
    uniqueContributors: 0,
    unresolvedRequestsCount: 0,
    verifiedResourceCount: 0,
    emergingNeedsCount: 0,
  });
  const [actions, setActions] = useState<ActionRequestClient[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [expandedTopicId, setExpandedTopicId] = useState<string | null>(null);
  const [renamingTopicId, setRenamingTopicId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [mergingTopicId, setMergingTopicId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Action Request creation & detail edits
  const [showNewActionForm, setShowNewActionForm] = useState(false);
  const [newActionTitle, setNewActionTitle] = useState('');
  const [newActionDesc, setNewActionDesc] = useState('');
  const [newActionDistrict, setNewActionDistrict] = useState('Ernakulam');
  const [assigneeDrafts, setAssigneeDrafts] = useState<Record<string, string>>({});
  const [taskDrafts, setTaskDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [evalDrafts, setEvalDrafts] = useState<
    Record<string, { summary: string; measurableResult: string; impactRating: number }>
  >({});

  const loadAll = useCallback(async () => {
    if (!serverAuthToken) return;
    try {
      const [sigRes, actRes] = await Promise.all([
        fetch('/api/signals/topics', { headers: { Authorization: `Bearer ${serverAuthToken}` } }),
        fetch('/api/actions', { headers: { Authorization: `Bearer ${serverAuthToken}` } }),
      ]);
      if (sigRes.ok) {
        const d = await sigRes.json();
        setTopics(d.topics || []);
        setSourceContribs(d.sourceContributions || []);
        if (d.summary) setSummary(d.summary);
      }
      if (actRes.ok) {
        const d = await actRes.json();
        setActions(d.actions || []);
      }
    } catch {
      // ignore offline
    }
  }, [serverAuthToken]);

  useEffect(() => {
    loadAll();
  }, [loadAll, realtimeTick]);

  const handleRunSignalAnalysis = async () => {
    if (!serverAuthToken) return;
    setAnalyzing(true);
    setFeedbackBanner(null);
    try {
      const res = await fetch('/api/signals/analyze', {
        method: 'POST',
        headers: { Authorization: `Bearer ${serverAuthToken}` },
      });
      if (res.ok) {
        await loadAll();
        setFeedbackBanner('AI Signal Intelligence updated strictly from active community review contributions.');
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleRenameTopic = async (topicId: string) => {
    if (!serverAuthToken || renameDraft.trim().length < 3) return;
    const res = await fetch(`/api/signals/topics/${topicId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({ title: renameDraft.trim() }),
    });
    if (res.ok) {
      setRenamingTopicId(null);
      setRenameDraft('');
      await loadAll();
    }
  };

  const handleMergeTopic = async (topicId: string) => {
    if (!serverAuthToken || !mergeTargetId) return;
    const res = await fetch(`/api/signals/topics/${topicId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({ mergeIntoTopicId: mergeTargetId }),
    });
    if (res.ok) {
      setMergingTopicId(null);
      setMergeTargetId('');
      await loadAll();
      setFeedbackBanner('Topics merged and re-ranked cleanly.');
    }
  };

  const handleConvertTopicToAction = async (topic: DiscoveredSignalTopicClient) => {
    if (!serverAuthToken) return;
    const firstContrib = sourceContribs.find(c => topic.contributionIds.includes(c.id));
    const res = await fetch('/api/actions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({
        title: `Action: ${topic.title}`,
        description: topic.summary,
        originWorkspace: 'community',
        district: firstContrib?.district || 'Ernakulam',
        sourceContributionIds: topic.contributionIds,
        sourceTopicId: topic.id,
      }),
    });
    if (res.ok) {
      setSubView('actions');
      await loadAll();
      setFeedbackBanner(`Created Action Request for "${topic.title}" with advisory AI routing.`);
    }
  };

  const handleCreateCustomAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverAuthToken) return;
    const res = await fetch('/api/actions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify({
        title: newActionTitle.trim(),
        description: newActionDesc.trim(),
        originWorkspace: 'community',
        district: newActionDistrict,
      }),
    });
    if (res.ok) {
      setShowNewActionForm(false);
      setNewActionTitle('');
      setNewActionDesc('');
      await loadAll();
    }
  };

  const patchAction = async (actionId: string, body: Record<string, unknown>) => {
    if (!serverAuthToken) return;
    const res = await fetch(`/api/actions/${actionId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverAuthToken}`,
      },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      await loadAll();
    }
  };

  if (!serverAuthToken || !serverAuthUser) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div className="space-y-1 max-w-md mx-auto">
          <h3 className="text-base font-bold text-slate-900">Sign In for Community Signal &amp; Action Engine</h3>
          <p className="text-sm text-slate-600">
            Access dynamically discovered community needs, human-review topic controls, and the 8-stage action tracker.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
        >
          Sign In to Continue
        </button>
        <AuthModal isOpen={authModalOpen} defaultMode="signup" onClose={() => setAuthModalOpen(false)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Mode Switch */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            AI Community Signal &amp; Action Engine
          </h1>
          <p className="text-sm text-slate-600">
            Discovers real community needs strictly from active contributions—never empty categories—and tracks actions to verified outcomes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 max-w-full">
            <button
              type="button"
              onClick={() => setSubView('signals')}
              className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                subView === 'signals' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              <span>Signal Topics ({topics.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('actions')}
              className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                subView === 'actions' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Action Engine ({actions.length})</span>
            </button>
          </div>
        </div>
      </div>

      {feedbackBanner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span>{feedbackBanner}</span>
          <button type="button" onClick={() => setFeedbackBanner(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Clean Tabular Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Active Topics', val: summary.activeTopicsCount },
          { label: 'Unique Contributors', val: summary.uniqueContributors },
          { label: 'Total Contributions', val: summary.totalContributions },
          { label: 'Unresolved Needs', val: summary.unresolvedRequestsCount },
          { label: 'Verified Resources', val: summary.verifiedResourceCount },
        ].map(stat => (
          <div key={stat.label} className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-xs text-slate-500 font-medium">{stat.label}</div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{stat.val}</div>
          </div>
        ))}
      </div>

      {subView === 'signals' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold text-slate-900">
              Discovered Community Topics (Ranked by Independent Voices, Urgency &amp; Outcomes)
            </div>
            <button
              type="button"
              onClick={handleRunSignalAnalysis}
              disabled={analyzing}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} />
              <span>{analyzing ? 'Analyzing Signals...' : 'Refresh AI Signal Discovery'}</span>
            </button>
          </div>

          {topics.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
              <Sparkles className="w-8 h-8 text-teal-700 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">No Active Community Topics Yet</h3>
              <p className="text-sm text-slate-600 max-w-lg mx-auto">
                Categories are never pre-populated or fabricated. As soon as participants submit questions, needs, or insights for community review, real topics will emerge here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {topics.map(topic => {
                const linkedContribs = sourceContribs.filter(c => topic.contributionIds.includes(c.id));
                const isExpanded = expandedTopicId === topic.id;
                const otherTopics = topics.filter(t => t.id !== topic.id);

                return (
                  <div key={topic.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        {renamingTopicId === topic.id ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={e => setRenameDraft(e.target.value)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm font-semibold w-full max-w-md min-w-0"
                            />
                            <button
                              type="button"
                              onClick={() => handleRenameTopic(topic.id)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingTopicId(null)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <h3 className="text-base font-bold text-slate-900">{topic.title}</h3>
                        )}

                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 tabular-nums">
                          <span>{topic.uniqueContributorCount} unique contributors</span>
                          <span aria-hidden="true">·</span>
                          <span>{topic.totalContributions} total contributions</span>
                          <span aria-hidden="true">·</span>
                          <span>{topic.unresolvedRequestsCount} unresolved</span>
                          {topic.emergingScore >= 4 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700 font-semibold">Emerging Need</span>
                            </>
                          )}
                          {topic.humanRenamed && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-teal-700 font-semibold">Human Refined</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingTopicId(topic.id);
                            setRenameDraft(topic.title);
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Rename</span>
                        </button>
                        {otherTopics.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setMergingTopicId(mergingTopicId === topic.id ? null : topic.id);
                              setMergeTargetId(otherTopics[0].id);
                            }}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <GitMerge className="w-3.5 h-3.5" />
                            <span>Merge</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleConvertTopicToAction(topic)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <span>Turn Into Action</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-sm text-slate-700 leading-relaxed">{topic.summary}</p>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 space-y-1">
                      <div>
                        <span className="font-semibold text-slate-800">Why grouped:</span> {topic.aiExplanation}
                      </div>
                      <div className="flex items-start gap-1.5">
                        {topic.hasUncertainItems && <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />}
                        <span>
                          <span className="font-semibold text-slate-800">Uncertainty &amp; review note:</span>{' '}
                          {topic.uncertaintyNote}
                        </span>
                      </div>
                    </div>

                    {mergingTopicId === topic.id && otherTopics.length > 0 && (
                      <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-indigo-950">Merge "{topic.title}" into:</span>
                        <select
                          value={mergeTargetId}
                          onChange={e => setMergeTargetId(e.target.value)}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-indigo-200 bg-white"
                        >
                          {otherTopics.map(ot => (
                            <option key={ot.id} value={ot.id}>
                              {ot.title}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleMergeTopic(topic.id)}
                          className="min-h-[36px] px-3 py-1 rounded-lg bg-indigo-700 text-white font-semibold cursor-pointer"
                        >
                          Confirm Merge
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => setExpandedTopicId(isExpanded ? null : topic.id)}
                        className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        {isExpanded
                          ? 'Hide source contributions'
                          : `Inspect ${linkedContribs.length} linked contribution(s)`}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="pt-3 border-t border-slate-100 space-y-2.5">
                        {linkedContribs.map(c => (
                          <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                            <div className="font-bold text-slate-900">{c.title}</div>
                            <div className="text-slate-500">
                              {c.contributorName} · {c.district} · {c.categoryType.replace('_', ' ')}
                              {c.needsHumanReview ? ' · Needs human check' : ''}
                            </div>
                            <p className="text-slate-700">{c.body}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {subView === 'actions' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold text-slate-900">
              8-Stage Coordination Action Lifecycle
            </div>
            <button
              type="button"
              onClick={() => setShowNewActionForm(v => !v)}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Action Request</span>
            </button>
          </div>

          {showNewActionForm && (
            <form
              onSubmit={handleCreateCustomAction}
              className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
            >
              <div className="text-sm font-bold text-slate-900">Submit Coordination Action Request</div>
              <input
                type="text"
                required
                minLength={3}
                value={newActionTitle}
                onChange={e => setNewActionTitle(e.target.value)}
                placeholder="Action title (e.g., Arrange parent listening workshop in Thrissur)"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <textarea
                rows={2}
                required
                minLength={5}
                value={newActionDesc}
                onChange={e => setNewActionDesc(e.target.value)}
                placeholder="What needs coordination and who should be involved?"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={newActionDistrict}
                  onChange={e => setNewActionDistrict(e.target.value)}
                  placeholder="District"
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-sm"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewActionForm(false)}
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Submit &amp; Classify
                  </button>
                </div>
              </div>
            </form>
          )}

          {actions.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
              <ClipboardCheck className="w-8 h-8 text-indigo-700 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">No Action Requests Yet</h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Convert any discovered community topic into an Action Request, or submit a new coordination need above.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {actions.map(act => {
                const currentStageIdx = STAGE_ORDER.findIndex(s => s.id === act.stage);
                const evalDraft = evalDrafts[act.id] || {
                  summary: act.outcomeEvaluation?.summary || '',
                  measurableResult: act.outcomeEvaluation?.measurableResult || '',
                  impactRating: act.outcomeEvaluation?.impactRating || 4,
                };

                return (
                  <div key={act.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">{act.title}</h3>
                        <div className="text-xs text-slate-500 mt-0.5">
                          Origin: {act.originWorkspace} · {act.district || 'Kerala'} · Review: {act.reviewStatus.replace('_', ' ')}
                          {act.responsibleStakeholderName ? ` · Lead: ${act.responsibleStakeholderName}` : ''}
                        </div>
                      </div>
                      <select
                        value={act.stage}
                        onChange={e => patchAction(act.id, { stage: e.target.value })}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
                      >
                        {STAGE_ORDER.map(s => (
                          <option key={s.id} value={s.id}>
                            Stage: {s.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <p className="text-sm text-slate-700">{act.description}</p>

                    {/* 8-Stage Progress Stepper */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5">
                      {STAGE_ORDER.map((st, idx) => {
                        const reached = idx <= currentStageIdx;
                        return (
                          <div
                            key={st.id}
                            className={`px-2 py-1.5 rounded-lg text-center text-[11px] font-semibold truncate ${
                              reached ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-500'
                            }`}
                            title={st.label}
                          >
                            {st.label}
                          </div>
                        );
                      })}
                    </div>

                    {/* AI Advisory Suggestion & Mandatory Human Approval */}
                    {act.aiRoutingSuggestion && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                        <div className="font-bold text-slate-900">
                          AI Advisory Routing: {act.aiClassification} (Suggested lead: {act.aiRoutingSuggestion.recommendedStakeholderRole})
                        </div>
                        <p className="text-slate-600">{act.aiRoutingSuggestion.rationale}</p>
                        <p className="text-amber-800">Note: {act.aiRoutingSuggestion.uncertaintyNote}</p>
                        {act.reviewStatus === 'pending_review' && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                patchAction(act.id, { reviewStatus: 'approved', adoptProposedSteps: true })
                              }
                              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-teal-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Human Approve &amp; Adopt Steps</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => patchAction(act.id, { reviewStatus: 'adjusted' })}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
                            >
                              Mark Adjusted by Human
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Assign Lead & Manage Tasks */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-slate-700">Tasks ({act.tasks.length})</div>
                        <div className="space-y-1.5">
                          {act.tasks.map(t => (
                            <label key={t.id} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={t.completed}
                                onChange={() => patchAction(act.id, { toggleTaskId: t.id })}
                              />
                              <span className={t.completed ? 'line-through text-slate-400' : ''}>{t.title}</span>
                            </label>
                          ))}
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={taskDrafts[act.id] || ''}
                            onChange={e => setTaskDrafts(p => ({ ...p, [act.id]: e.target.value }))}
                            placeholder="Add concrete task..."
                            className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const title = (taskDrafts[act.id] || '').trim();
                              if (!title) return;
                              patchAction(act.id, { addTaskTitle: title });
                              setTaskDrafts(p => ({ ...p, [act.id]: '' }));
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer shrink-0"
                          >
                            Add
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="text-xs font-bold text-slate-700">Stakeholder Assignment &amp; Updates</div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={assigneeDrafts[act.id] ?? (act.responsibleStakeholderName || '')}
                            onChange={e => setAssigneeDrafts(p => ({ ...p, [act.id]: e.target.value }))}
                            placeholder="Assign responsible coordinator..."
                            className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const name = (assigneeDrafts[act.id] || '').trim();
                              if (!name) return;
                              patchAction(act.id, { responsibleStakeholderName: name });
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer shrink-0"
                          >
                            Assign
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={noteDrafts[act.id] || ''}
                            onChange={e => setNoteDrafts(p => ({ ...p, [act.id]: e.target.value }))}
                            placeholder="Log progress update..."
                            className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const note = (noteDrafts[act.id] || '').trim();
                              if (!note) return;
                              patchAction(act.id, { updateNote: note });
                              setNoteDrafts(p => ({ ...p, [act.id]: '' }));
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer shrink-0"
                          >
                            Post
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Outcome Evaluation */}
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="text-xs font-bold text-slate-700">
                        Outcome Evaluation {act.outcomeEvaluation ? '· Recorded' : ''}
                      </div>
                      {act.outcomeEvaluation ? (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                          <div className="font-semibold">
                            Measurable Result: {act.outcomeEvaluation.measurableResult} (Impact {act.outcomeEvaluation.impactRating}/5)
                          </div>
                          <div>{act.outcomeEvaluation.summary}</div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={evalDraft.measurableResult}
                            onChange={e =>
                              setEvalDrafts(p => ({
                                ...p,
                                [act.id]: { ...evalDraft, measurableResult: e.target.value },
                              }))
                            }
                            placeholder="Measurable result (e.g. 64 students joined)"
                            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                          />
                          <input
                            type="text"
                            value={evalDraft.summary}
                            onChange={e =>
                              setEvalDrafts(p => ({
                                ...p,
                                [act.id]: { ...evalDraft, summary: e.target.value },
                              }))
                            }
                            placeholder="Evaluation summary..."
                            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              evalDraft.measurableResult.trim() &&
                              patchAction(act.id, { outcomeEvaluation: evalDraft })
                            }
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Record Final Outcome
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
