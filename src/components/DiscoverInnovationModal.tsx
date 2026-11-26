import React from 'react';
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Link2,
  MessageSquare,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';

interface DiscoverInnovationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PIPELINE_STEPS = [
  { label: 'PEOPLE', sub: 'Individuals, supporters, learners, clinicians, organizers', Icon: Users },
  { label: 'CONNECTIONS', sub: 'Consent-first links with strict privacy rules', Icon: Link2 },
  { label: 'SHARED KNOWLEDGE', sub: 'Voluntary questions, needs & insights', Icon: MessageSquare },
  { label: 'AI INTELLIGENCE', sub: 'Discovers real themes from active inputs', Icon: Brain },
  { label: 'COORDINATED ACTION', sub: 'Human-reviewed tasks & follow-ups', Icon: ClipboardCheck },
  { label: 'MEASURABLE IMPACT', sub: 'Verified completion & outcomes', Icon: TrendingUp },
];

const INNOVATION_POINTS = [
  {
    num: '01',
    title: 'Four Public Workspaces + Restricted Clinical Care',
    desc: 'Recover & Rebuild, Supporter, Learner, and Community Builder work smoothly together while Therapist stays strictly protected.',
  },
  {
    num: '02',
    title: 'Consent-Controlled Connections Across Roles',
    desc: 'Every cross-role relationship has a clear purpose, granular permissions, and one-tap revocation.',
  },
  {
    num: '03',
    title: 'ClearPath Connect & Shared Support Spaces',
    desc: 'Real-time direct chats stay strictly separated from shared goal spaces, follow-ups, and approved progress updates.',
  },
  {
    num: '04',
    title: 'Zero Empty Categories — Dynamic AI Signal Discovery',
    desc: 'Community Builder never displays fake empty folders. Topics emerge purely from genuine community contributions.',
  },
  {
    num: '05',
    title: 'Independent Voices Over Repeated Noise',
    desc: 'Multi-factor ranking distinguishes unique contributors from repeated posts by a single person.',
  },
  {
    num: '06',
    title: 'Human Review Before Action',
    desc: 'AI suggests classifications, merges, and routing—with clear uncertainty notes—while humans rename, approve, or adjust.',
  },
  {
    num: '07',
    title: '8-Stage Action Engine Closing the Loop',
    desc: 'Every approved community need moves visibly from submitted and assigned to completed and outcome-evaluated.',
  },
  {
    num: '08',
    title: 'Built for Everyday Clarity',
    desc: 'Designed so a ninth-grade student, first-time smartphone user, older adult, and clinician can each act comfortably without jargon.',
  },
];

export const DiscoverInnovationModal: React.FC<DiscoverInnovationModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-5 sm:p-8 space-y-8">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="space-y-1">
            <div className="text-xs font-bold text-teal-700">ClearPath AI Innovation Architecture</div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              How Shared Knowledge Becomes Coordinated Impact
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Discover Our Innovation"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Visual Pipeline */}
        <section aria-label="Coordination pipeline" className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900">End-to-End Connected Intelligence Flow</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {PIPELINE_STEPS.map((step, idx) => {
              const Icon = step.Icon;
              return (
                <div
                  key={step.label}
                  className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-3"
                >
                  <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-teal-700 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <span className="tabular-nums text-slate-400">0{idx + 1}</span>
                      <span>{step.label}</span>
                      {idx < PIPELINE_STEPS.length - 1 && (
                        <ArrowRight className="w-3 h-3 text-slate-400 hidden lg:inline" />
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{step.sub}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 8 Core Innovation Points */}
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Eight Pillars Behind ClearPath AI</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {INNOVATION_POINTS.map(pt => (
              <div key={pt.num} className="p-4 rounded-2xl border border-slate-200 bg-white space-y-1.5">
                <div className="text-xs font-bold text-indigo-700 tabular-nums">{pt.num}. {pt.title}</div>
                <p className="text-sm text-slate-600 leading-relaxed">{pt.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
            <span>Privacy boundaries, consent scopes, and audit trails are enforced at every step.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
          >
            Back to ClearPath AI
          </button>
        </div>
      </div>
    </div>
  );
};
