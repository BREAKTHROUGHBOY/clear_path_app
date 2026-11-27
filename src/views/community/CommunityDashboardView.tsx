import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Layers,
  Calendar,
  CheckSquare,
  Users,
  Plus,
  MapPin,
  Clock,
  PhoneCall,
  Copy,
  Check,
  Sparkles,
  MessageCircle,
  ArrowRight,
} from 'lucide-react';
import { calculateCommunityImpactMetrics } from '../../utils/logic';
import { CommunityActiveTab } from '../../components/CommunityTopHeader';
import { copyPhoneToClipboard } from '../../utils/clipboard';
import communityImpactImg from '../../assets/images/community_youth_action_1795674640560.jpg';

interface CommunityDashboardViewProps {
  onNavigateTab?: (tab: CommunityActiveTab) => void;
  onOpenCreateProgramme: () => void;
  onOpenCreateEvent: () => void;
  onOpenCreateTask: () => void;
}

export const CommunityDashboardView: React.FC<CommunityDashboardViewProps> = ({
  onNavigateTab,
  onOpenCreateProgramme,
  onOpenCreateEvent,
  onOpenCreateTask,
}) => {
  const {
    communityOrg,
    communityProgrammes,
    communityEvents,
    communityTasks,
    communityFeedback,
    language,
  } = useApp();

  const [copied14405, setCopied14405] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const metrics = calculateCommunityImpactMetrics(
    communityProgrammes,
    communityEvents,
    communityTasks,
    communityFeedback
  );

  const nextEvent = communityEvents
    .filter(e => e.status === 'scheduled')
    .sort((a, b) => a.date.localeCompare(b.date))[0];

  const pendingTasks = communityTasks.filter(t => t.status !== 'completed');

  const handleCopy14405 = async () => {
    const ok = await copyPhoneToClipboard('14405');
    if (ok) {
      setCopied14405(true);
      setTimeout(() => setCopied14405(false), 1800);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Calm Light-First Hero: Community Coordination + Signal Intelligence + Connect */}
      <section className="relative bg-white border border-teal-200 rounded-3xl p-6 sm:p-8 text-slate-900 shadow-xs overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-4 flex-1 min-w-0">
            <div className="space-y-2 max-w-xl">
              <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold text-teal-800 uppercase tracking-wider">
                <span>{language === 'ml' ? 'റോൾ 04 · കമ്മ്യൂണിറ്റി ബിൽഡർ' : 'Role 04 · Community Builder'}</span>
                {communityOrg?.district && (
                  <span className="inline-flex items-center gap-1 text-slate-600 font-semibold normal-case">
                    <span aria-hidden="true">·</span>
                    <MapPin className="w-3.5 h-3.5 text-teal-700" />
                    {communityOrg.district}
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight text-balance">
                {communityOrg?.name ||
                  (language === 'ml'
                    ? 'കമ്മ്യൂണിറ്റി പ്രതിരോധ പദ്ധതികൾ'
                    : 'Lead local prevention in your neighbourhood')}
              </h1>

              <p className="text-sm text-slate-600 leading-relaxed">
                {language === 'ml'
                  ? 'ജനകീയ സിഗ്നലുകൾ പരിശോധിച്ച് ലളിതമായ ബോധവൽക്കരണ പരിപാടികളും ആക്ഷൻ പ്ലാനുകളും ആസൂത്രണം ചെയ്യുക.'
                  : 'Inspect real community signals discovered by AI, launch 8-stage coordinated actions, connect with participants, and record local drives.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('signals')}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl bg-teal-800 hover:bg-teal-900 text-white shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>{language === 'ml' ? 'സിഗ്നൽ & ആക്ഷൻ എഞ്ചിൻ' : 'Open Signal & Actions'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenCreateProgramme}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-950 border border-teal-200 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 text-teal-800" />
                <span>{language === 'ml' ? 'പുതിയ പദ്ധതി' : 'New Prevention Drive'}</span>
              </button>

              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('connect')}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4 text-teal-700" />
                  <span>{language === 'ml' ? 'കണക്റ്റ് & ഷെയർ' : 'Connect & Share'}</span>
                </button>
              )}
            </div>
          </div>

          {!heroImgFailed && (
            <div className="w-full lg:w-[300px] xl:w-[340px] shrink-0">
              <div className="aspect-[4/3] w-full rounded-2xl overflow-hidden border border-teal-200/70 bg-teal-50/40 shadow-xs">
                <img
                  src={communityImpactImg}
                  alt="Community prevention coordinator leading educators, youth, and public-health volunteers across Kerala district outreach"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Clean Clickable 3-Stat Glance Row */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab?.('programmes')}
          className="bg-white hover:border-teal-300 border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-xs font-semibold text-slate-500">Active Drives</div>
            <div className="text-xl sm:text-2xl font-extrabold text-teal-950 font-mono-tabular mt-0.5">
              {metrics.activeProgrammes}
            </div>
          </div>
          <Layers className="w-5 h-5 text-teal-700 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('analytics')}
          className="bg-white hover:border-teal-300 border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-xs font-semibold text-slate-500">People Reached</div>
            <div className="text-xl sm:text-2xl font-extrabold text-teal-950 font-mono-tabular mt-0.5">
              {metrics.totalActualAttendance}
            </div>
          </div>
          <Users className="w-5 h-5 text-amber-600 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('team_tasks')}
          className="bg-white hover:border-teal-300 border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-xs font-semibold text-slate-500">Tasks Done</div>
            <div className="text-xl sm:text-2xl font-extrabold text-teal-950 font-mono-tabular mt-0.5">
              {metrics.taskCompletionRatePct}%
            </div>
          </div>
          <CheckSquare className="w-5 h-5 text-teal-700 shrink-0" />
        </button>
      </section>

      {/* Focused 2-Card Centerpiece */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Card 1: Next Scheduled Session */}
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Next Session</h2>
              <p className="text-sm text-slate-500">Upcoming campus or neighbourhood workshop</p>
            </div>
          </div>

          {nextEvent ? (
            <div className="p-4 rounded-2xl bg-teal-50/50 border border-teal-200/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">{nextEvent.title}</h3>
                <span className="text-xs font-bold text-teal-900 bg-white px-2.5 py-0.5 rounded-lg border border-teal-200 font-mono-tabular">
                  ~{nextEvent.expectedAttendance} people
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1 font-mono-tabular">
                  <Calendar className="w-3.5 h-3.5 text-teal-700" />
                  {nextEvent.date}
                </span>
                {nextEvent.startTime && (
                  <span className="inline-flex items-center gap-1 font-mono-tabular">
                    <Clock className="w-3.5 h-3.5 text-teal-700" />
                    {nextEvent.startTime}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                  <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  {nextEvent.venue}
                </span>
              </div>
            </div>
          ) : (
            <div className="py-4 text-sm text-slate-500">
              No session scheduled yet. Add your first campus workshop or community briefing.
            </div>
          )}

          <button
            type="button"
            onClick={onOpenCreateEvent}
            className="w-full py-2.5 bg-teal-900 hover:bg-teal-950 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Schedule Session</span>
          </button>
        </div>

        {/* Card 2: Pending Volunteer Step & Official Helpline */}
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <CheckSquare className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Team Priority</h2>
                  <p className="text-sm text-slate-500">
                    {pendingTasks.length} pending {pendingTasks.length === 1 ? 'task' : 'tasks'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenCreateTask}
                className="text-xs font-bold text-teal-800 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>

            {pendingTasks.length > 0 ? (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">{pendingTasks[0].title}</div>
                  <div className="text-xs text-slate-500 font-mono-tabular mt-0.5">
                    Due {pendingTasks[0].dueDate}
                  </div>
                </div>
                <span className="text-xs uppercase font-bold px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 shrink-0">
                  {pendingTasks[0].priority}
                </span>
              </div>
            ) : (
              <p className="text-sm text-slate-500">No pending volunteer tasks right now.</p>
            )}
          </div>

          <div className="p-4 rounded-2xl bg-teal-950 text-white flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Kerala Referral Desk
              </div>
              <div className="text-sm text-teal-100 mt-0.5">Vimukthi 14405 · DISHA 1056</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopy14405}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                title="Copy 14405"
              >
                {copied14405 ? <Check className="w-4 h-4 text-amber-300" /> : <Copy className="w-4 h-4" />}
              </button>
              <a
                href="tel:14405"
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-teal-950 text-xs font-extrabold inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>14405</span>
              </a>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
};
