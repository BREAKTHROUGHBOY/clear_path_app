import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { copyPhoneToClipboard } from '../utils/clipboard';
import { calculateActivityConsistency } from '../utils/logic';
import { CARE_RELAY_STATUS_META } from '../utils/careRelay';
import role1MechanicsImg from '../assets/images/role1_recovery_mechanics_1795754290205.jpg';
import {
  Sparkles,
  Check,
  Gamepad2,
  PhoneCall,
  Target,
  ArrowRight,
  Loader2,
  Flame,
  Copy,
  NotebookPen,
  CheckCircle2,
  Smile,
  Sun,
  Wind,
  BatteryLow,
  CloudRain,
  Stethoscope,
  MessageCircle,
} from 'lucide-react';
import { MoodType, TriggerJournalEntry } from '../types';

interface Props {
  onSelectTab: (tab: string) => void;
  onOpenQuickLog?: () => void;
  onEditOnboarding?: () => void;
}

export const DashboardView: React.FC<Props> = ({ onSelectTab }) => {
  const {
    language,
    userProfile,
    dailyLogs,
    addDailyLog,
    addTriggerEntry,
    habitChallenges,
    toggleHabitChallengeDay,
    goals,
    gameStats,
    careRelays,
    clientAssignments,
    clientAppointments,
    carePlanProposals,
  } = useApp();

  const todayISO = new Date().toISOString().split('T')[0];

  const [selectedMood, setSelectedMood] = useState<MoodType>('steady');
  const [quickNote, setQuickNote] = useState('');
  const [triggerCat, setTriggerCat] = useState<'none' | TriggerJournalEntry['triggerCategory']>('none');
  const [aiReflectLoading, setAiReflectLoading] = useState(false);
  const [aiInsight, setAiInsight] = useState<{ reflection: string; microStep: string } | null>(null);
  const [checkInSavedBanner, setCheckInSavedBanner] = useState(false);
  const [copied14405, setCopied14405] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const activeGoals = goals.filter(g => !g.completed);
  const last7Days = calculateActivityConsistency(dailyLogs, 7);
  const activeDaysCount = last7Days.filter(d => d.hasLog).length;
  const totalGamesPlayed = Object.values(gameStats).reduce((acc, s) => acc + s.sessionsPlayed, 0);

  const moods: { id: MoodType; label: string; labelMl: string; icon: React.ElementType }[] = [
    { id: 'steady', label: 'Steady', labelMl: 'ശാന്തം', icon: Smile },
    { id: 'hopeful', label: 'Hopeful', labelMl: 'പ്രതീക്ഷ', icon: Sun },
    { id: 'restless', label: 'Restless', labelMl: 'അസ്വസ്ഥം', icon: Wind },
    { id: 'tired', label: 'Tired', labelMl: 'ക്ഷീണിതം', icon: BatteryLow },
    { id: 'heavy', label: 'Heavy', labelMl: 'ഭാരം', icon: CloudRain },
  ];

  const handleCopy14405 = async () => {
    const ok = await copyPhoneToClipboard('14405');
    if (ok) {
      setCopied14405(true);
      setTimeout(() => setCopied14405(false), 2000);
    }
  };

  const handleSaveAndAnalyze = async (withAi: boolean) => {
    addDailyLog({
      date: todayISO,
      type: 'quick',
      mood: selectedMood,
      quickNote: quickNote.trim() || undefined,
      completedActivities: [],
      tags: triggerCat !== 'none' ? [triggerCat] : [],
    });

    if (triggerCat !== 'none') {
      addTriggerEntry({
        date: todayISO,
        triggerCategory: triggerCat,
        intensity: selectedMood === 'heavy' || selectedMood === 'restless' ? 4 : 2,
        situation: quickNote.trim() || `${triggerCat} spike noted during check-in`,
        copingMove: 'Logged in ClearPath Dashboard',
      });
    }

    setCheckInSavedBanner(true);
    setTimeout(() => setCheckInSavedBanner(false), 3000);

    if (withAi) {
      setAiReflectLoading(true);
      try {
        const res = await fetch('/api/ai/reflect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'checkin',
            mood: selectedMood,
            note: quickNote.trim(),
            triggerCategory: triggerCat === 'none' ? '' : triggerCat,
            language,
          }),
        });
        const data = await res.json();
        setAiInsight({ reflection: data.reflection, microStep: data.microStep });
      } catch {
        setAiInsight({
          reflection: 'Checking in calmly reinforces steady focus over impulsive urges.',
          microStep: 'Take 5 slow breaths or open a 2-minute reset in the Features hub.',
        });
      } finally {
        setAiReflectLoading(false);
      }
    }

    setQuickNote('');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Calm Light-First Hero: Role Clarity + Primary Actions + Framed Illustration */}
      <section className="relative rounded-3xl bg-white border border-indigo-200/80 text-slate-900 p-6 sm:p-8 shadow-xs overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-4 flex-1 min-w-0">
            <div className="space-y-2 max-w-xl">
              <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-800 uppercase tracking-wider">
                <span>{language === 'ml' ? 'റോൾ 01 · വ്യക്തിഗത ഇടം' : 'Role 01 · Recover & Rebuild'}</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                {userProfile
                  ? language === 'ml'
                    ? `സ്വാഗതം, ${userProfile.name}`
                    : `Steady step today, ${userProfile.name}.`
                  : language === 'ml'
                  ? 'ഇന്ന് ഒരു ചെറിയ ചുവട്.'
                  : 'One steady step today.'}
              </h1>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {language === 'ml'
                  ? 'സ്വകാര്യമായ ദൈനംദിന ചെക്ക്-ഇൻ, ശീലങ്ങൾ, കണക്ഷൻ സർക്കിൾ.'
                  : 'Private daily check-ins, habit steps, and your consent-controlled circle.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectTab('navigator')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>{language === 'ml' ? 'സാഹചര്യം മനസ്സിലാക്കുക' : 'Understand My Situation'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onSelectTab('connect')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 text-teal-700" />
                <span>{language === 'ml' ? 'കണക്റ്റ് & ഷെയർ' : 'Connect & Share'}</span>
              </button>

              <div className="inline-flex items-center rounded-xl overflow-hidden border border-rose-200 bg-rose-50">
                <a
                  href="tel:14405"
                  className="min-h-[44px] px-3 py-2.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors tabular-nums"
                  title="Call Kerala Vimukthi Helpline 14405"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>14405</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopy14405}
                  title="Copy 14405"
                  className="min-h-[44px] px-2.5 py-2.5 text-rose-800 hover:bg-rose-100 text-xs font-bold cursor-pointer"
                >
                  {copied14405 ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <div className="w-full lg:w-[320px] xl:w-[360px] shrink-0">
            <div className="aspect-[4/3] w-full rounded-2xl overflow-hidden border border-indigo-200/80 bg-[#FFF8EB] shadow-xs">
              {!heroImgFailed ? (
                <img
                  src={role1MechanicsImg}
                  alt="Private daily check-in journal beside a deep indigo wave calming into golden stepping stones under a consent shield with three supportive lantern orbs"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-indigo-950 via-indigo-900 to-amber-700 text-white">
                  <Sparkles className="w-8 h-8 text-amber-300 mb-2" />
                  <span className="text-xs font-bold">Daily Check-In · Steady Path · Protected Circle</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Active Clinician Proposals / Assigned Tasks / Next Visit (only shown when active) */}
      {carePlanProposals.filter(p => p.status === 'proposed' || p.status === 'user_reviewed').length > 0 && (
        <section className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-indigo-950">
            <Stethoscope className="w-4 h-4 text-indigo-800 shrink-0" />
            <span>
              <strong>
                {carePlanProposals.filter(p => p.status === 'proposed' || p.status === 'user_reviewed').length} Clinician Plan Proposal
              </strong>{' '}
              ready for your agreement.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('rebuild')}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-950 text-white text-xs font-bold cursor-pointer"
          >
            Review Plan
          </button>
        </section>
      )}

      {clientAssignments.filter(a => a.status !== 'completed' && a.status !== 'reviewed').length > 0 && (
        <section className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <Stethoscope className="w-4 h-4 text-amber-800 shrink-0" />
            <span>
              <strong>
                {clientAssignments.filter(a => a.status !== 'completed' && a.status !== 'reviewed').length} Assigned Activity
              </strong>{' '}
              from your clinician.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('tools')}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-950 text-white text-xs font-bold cursor-pointer"
          >
            Open Activity
          </button>
        </section>
      )}

      {clientAppointments.length > 0 && (
        <section className="bg-emerald-50/75 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-emerald-950">
            <Stethoscope className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              <strong>Next Appointment:</strong> {clientAppointments[0].appointmentDate}
              {clientAppointments[0].appointmentTime ? ` · ${clientAppointments[0].appointmentTime}` : ''} with {clientAppointments[0].therapistName}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('calendar')}
            className="px-3 py-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold cursor-pointer"
          >
            Calendar ({clientAppointments.length})
          </button>
        </section>
      )}

      {/* Clean Clickable 3-Stat Glance Row */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
        <button
          type="button"
          onClick={() => onSelectTab('progress')}
          className="bg-white hover:border-indigo-300 rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-[11px] sm:text-xs font-semibold text-slate-500">
              {language === 'ml' ? '7-ദിന തുടർച്ച' : '7-Day Continuity'}
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-indigo-950 font-mono-tabular mt-0.5">
              {activeDaysCount} / 7
            </div>
          </div>
          <Flame className={`w-5 h-5 shrink-0 ${activeDaysCount > 0 ? 'text-amber-500' : 'text-slate-300'}`} />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('games')}
          className="bg-white hover:border-indigo-300 rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-[11px] sm:text-xs font-semibold text-slate-500">
              {language === 'ml' ? 'മസ്തിഷ്ക പരിശീലനം' : 'Brain Resets'}
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-indigo-950 font-mono-tabular mt-0.5">
              {totalGamesPlayed}
            </div>
          </div>
          <Gamepad2 className="w-5 h-5 shrink-0 text-amber-600" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('rebuild')}
          className="bg-white hover:border-indigo-300 rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-[11px] sm:text-xs font-semibold text-slate-500">
              {language === 'ml' ? 'സജീവ ലക്ഷ്യങ്ങൾ' : 'Active Goals'}
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-indigo-950 font-mono-tabular mt-0.5">
              {activeGoals.length}
            </div>
          </div>
          <Target className="w-5 h-5 shrink-0 text-indigo-700" />
        </button>
      </section>

      {/* Focused 2-Card Centerpiece (No Duplicate Sidebars or Link Grids) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Primary Role Action: Quick Mood & Trigger Check-In */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 space-y-5 shadow-xs">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-3.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-900 flex items-center justify-center shrink-0">
              <NotebookPen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-indigo-950">
                {language === 'ml' ? 'ഇന്നത്തെ ചെക്ക്-ഇൻ' : 'Today’s Check-In'}
              </h2>
              <p className="text-xs text-slate-500">
                {language === 'ml' ? 'സ്വകാര്യമായി സൂക്ഷിക്കുന്നു.' : 'Private to your browser. Tap mood and save calmly.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {moods.map(m => {
              const IconComp = m.icon;
              const selected = selectedMood === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMood(m.id)}
                  className={`p-2.5 rounded-xl border text-center flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                    selected
                      ? 'bg-indigo-950 border-indigo-950 text-white shadow-xs'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-300'
                  }`}
                >
                  <IconComp className={`w-4 h-4 ${selected ? 'text-amber-300' : 'text-indigo-700'}`} />
                  <span className="text-[11px] font-bold truncate max-w-full">
                    {language === 'ml' ? m.labelMl : m.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['none', 'stress', 'social', 'boredom', 'environment', 'sleep_deficit'] as const).map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => setTriggerCat(cat)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize border cursor-pointer transition-colors ${
                  triggerCat === cat
                    ? 'bg-amber-50 border-amber-500 text-amber-950 font-bold'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat === 'none' ? 'No trigger' : cat.replace('_', ' ')}
              </button>
            ))}
          </div>

          <textarea
            rows={4}
            maxLength={3000}
            value={quickNote}
            onChange={e => setQuickNote(e.target.value)}
            placeholder={
              language === 'ml'
                ? 'ഇന്നത്തെ അവസ്ഥയെക്കുറിച്ച് ഒരു വരിയോ ഒരു വലിയ പാരഗ്രാഫോ ഇവിടെ സ്വകാര്യമായി എഴുതാം...'
                : 'Write a short note or a whole paragraph about today—whatever helps get it off your mind...'
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm text-slate-900 placeholder:text-slate-400 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
          />

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {checkInSavedBanner ? (
              <span className="text-xs font-bold text-indigo-800 inline-flex items-center gap-1">
                <Check className="w-4 h-4 text-amber-600" />
                <span>{language === 'ml' ? 'സ്വകാര്യമായി സൂക്ഷിച്ചു' : 'Saved locally'}</span>
              </span>
            ) : (
              <span className="text-[11px] text-slate-400">Encrypted locally</span>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => handleSaveAndAnalyze(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
              >
                {language === 'ml' ? 'സേവ്' : 'Save'}
              </button>
              <button
                type="button"
                disabled={aiReflectLoading}
                onClick={() => handleSaveAndAnalyze(true)}
                className="px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {aiReflectLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>{language === 'ml' ? 'എഐ നിർദ്ദേശം' : 'Save & AI Insight'}</span>
              </button>
            </div>
          </div>

          {aiInsight && (
            <div className="p-4 rounded-xl bg-indigo-50/80 border border-indigo-200 space-y-1.5 animate-in fade-in duration-150">
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
                ClearPath AI
              </div>
              <p className="text-xs sm:text-sm text-indigo-950 font-medium leading-relaxed">
                {aiInsight.reflection}
              </p>
              <p className="text-xs text-amber-900 font-semibold pt-1">
                Next step: {aiInsight.microStep}
              </p>
            </div>
          )}
        </div>

        {/* Today's Habit Checklist */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-xs">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-3.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-indigo-950">
                {language === 'ml' ? 'ഇന്നത്തെ നല്ല ശീലങ്ങൾ' : 'Today’s Healthy Habits'}
              </h2>
              <p className="text-sm text-slate-500">Tap any item to mark it done today</p>
            </div>
          </div>

          <div className="space-y-2.5">
            {habitChallenges.map(ch => {
              const doneToday = ch.completedDates.includes(todayISO);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => toggleHabitChallengeDay(ch.id, todayISO)}
                  className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                    doneToday
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-950'
                      : 'bg-slate-50/70 border-slate-200 text-slate-800 hover:border-indigo-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">
                      {language === 'ml' ? ch.titleMl : ch.title}
                    </div>
                    <div className="text-xs text-slate-500 font-mono-tabular">
                      {ch.completedDates.length}/{ch.targetDays} days
                    </div>
                  </div>
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                      doneToday
                        ? 'bg-indigo-900 text-amber-400'
                        : 'bg-white border border-slate-300 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Active Care Relay Handoff Strip */}
      {careRelays.filter(r => !r.revokedAt && r.status !== 'closed').length > 0 && (
        <section className="bg-white rounded-3xl border border-indigo-200 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-indigo-800">
              Active Centre Support Request
            </div>
            {careRelays
              .filter(r => !r.revokedAt && r.status !== 'closed')
              .slice(0, 1)
              .map(relay => (
                <div key={relay.id} className="text-sm text-slate-700">
                  <strong className="text-indigo-950">{relay.centerName}</strong> ·{' '}
                  <span className="font-semibold text-amber-800">
                    {CARE_RELAY_STATUS_META[relay.status].label}
                  </span>
                </div>
              ))}
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('support')}
            className="px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-950 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
          >
            <span>View in Care Map</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}
    </div>
  );
};
