import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  ActionRequestClient,
  CommunityContributionClient,
  ConnectAttachmentClient,
  CoordinationRelationshipType,
  CoordinationScopeKey,
  DiscoveredSignalTopicClient,
  WorkspaceRoleTag,
} from '../src/types/index.ts';
import type { ClearPathDatabase, ServerUser } from './store.ts';
import { makeId } from './store.ts';

export const ALL_COORDINATION_SCOPES: CoordinationScopeKey[] = [
  'direct_messages',
  'shared_goals',
  'followup_schedule',
  'assigned_tasks',
  'approved_updates',
  'progress_summaries',
  'community_contributions',
  'programme_coordination',
];

const SAFE_ATTACHMENT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
]);

const MAX_ATTACHMENT_BYTES = 350 * 1024;

export function normalizeWorkspaceRole(
  raw: unknown,
  fallbackAccountRole?: ServerUser['role']
): WorkspaceRoleTag {
  if (raw === 'personal' || raw === 'supporter' || raw === 'learner' || raw === 'community' || raw === 'therapist') {
    return raw;
  }
  if (fallbackAccountRole === 'therapist') return 'therapist';
  if (fallbackAccountRole === 'community') return 'community';
  return 'personal';
}

export function inferRelationshipType(
  roleA: WorkspaceRoleTag,
  roleB: WorkspaceRoleTag,
  programmeId?: string
): CoordinationRelationshipType | null {
  const pair = [roleA, roleB].sort().join(':');
  switch (pair) {
    case 'personal:therapist':
      return 'recover_therapist';
    case 'personal:supporter':
      return 'recover_supporter';
    case 'community:personal':
      return 'recover_community';
    case 'supporter:therapist':
      return 'supporter_therapist';
    case 'community:supporter':
      return 'supporter_community';
    case 'community:learner':
      return 'learner_community';
    case 'community:therapist':
      return 'therapist_community';
    default:
      if (programmeId && programmeId.trim().length > 0) {
        return 'programme_collaboration';
      }
      return null;
  }
}

export function validateRelationshipRequest(
  db: ClearPathDatabase,
  requester: ServerUser,
  requesterWorkspace: WorkspaceRoleTag,
  recipient: ServerUser,
  recipientWorkspace: WorkspaceRoleTag,
  requestedRelType?: CoordinationRelationshipType,
  programmeId?: string
): { ok: true; relationshipType: CoordinationRelationshipType } | { ok: false; error: string } {
  // Never connect with platform admin via public coordination flows
  if (requester.role === 'admin' || recipient.role === 'admin') {
    return { ok: false, error: 'Administrative accounts cannot participate in user coordination connections.' };
  }
  if (requester.id === recipient.id) {
    return { ok: false, error: 'Cannot create a coordination connection with yourself.' };
  }

  // Verify approved therapist constraint
  if (
    (requesterWorkspace === 'therapist' || requester.role === 'therapist') &&
    requester.verificationStatus !== 'approved'
  ) {
    return { ok: false, error: 'Therapist verification is required before initiating coordination connections.' };
  }
  if (
    (recipientWorkspace === 'therapist' || recipient.role === 'therapist') &&
    recipient.verificationStatus !== 'approved'
  ) {
    return { ok: false, error: 'Selected therapist is not yet approved for coordination connections.' };
  }

  // Ensure contextual programme authorization if programme_collaboration is requested
  if (requestedRelType === 'programme_collaboration' || programmeId) {
    const cleanProgId = String(programmeId || '').trim();
    const existsProgramme =
      db.programmes.some(p => p.id === cleanProgId) ||
      db.actionRequests.some(a => a.id === cleanProgId);
    if (!cleanProgId || !existsProgramme) {
      return { ok: false, error: 'Programme collaboration requires a valid authorized programme or initiative.' };
    }
    return { ok: true, relationshipType: 'programme_collaboration' };
  }

  const inferred = inferRelationshipType(requesterWorkspace, recipientWorkspace);
  if (!inferred) {
    return {
      ok: false,
      error:
        'Cross-role connections are only allowed for approved ClearPath coordination relationships or authorized shared programmes.',
    };
  }
  if (requestedRelType && requestedRelType !== inferred) {
    return {
      ok: false,
      error: `Relationship type "${requestedRelType}" does not match workspaces (${requesterWorkspace} and ${recipientWorkspace}).`,
    };
  }
  return { ok: true, relationshipType: inferred };
}

export function sanitizeScopes(raw: unknown, relationshipType: CoordinationRelationshipType): CoordinationScopeKey[] {
  const allowedSet = new Set<string>(ALL_COORDINATION_SCOPES);
  const cleaned = Array.isArray(raw)
    ? Array.from(new Set(raw.map(String).filter(s => allowedSet.has(s)))) as CoordinationScopeKey[]
    : [];

  if (cleaned.length > 0) return cleaned;

  // Sensible minimal defaults per relationship
  if (relationshipType === 'recover_supporter') {
    return ['direct_messages', 'shared_goals', 'followup_schedule', 'approved_updates'];
  }
  if (relationshipType === 'recover_therapist' || relationshipType === 'supporter_therapist') {
    return ['direct_messages', 'shared_goals', 'followup_schedule', 'assigned_tasks', 'approved_updates', 'progress_summaries'];
  }
  return ['direct_messages', 'community_contributions', 'programme_coordination'];
}

export function hasAcceptedCoordinationConnection(
  db: ClearPathDatabase,
  userA: string,
  userB: string,
  requiredScope?: CoordinationScopeKey
): boolean {
  // Check unified coordinationConnections first
  const coordMatch = db.coordinationConnections.find(
    c =>
      c.status === 'accepted' &&
      ((c.requesterId === userA && c.recipientId === userB) ||
        (c.requesterId === userB && c.recipientId === userA))
  );
  if (coordMatch) {
    if (!requiredScope) return true;
    return coordMatch.sharedScopes.includes(requiredScope);
  }

  // Also honor legacy accepted TherapistConnection for Recover <-> Therapist direct coordination
  const legacyTherapistConn = db.connections.find(
    c =>
      c.status === 'accepted' &&
      ((c.clientId === userA && c.therapistId === userB) ||
        (c.therapistId === userA && c.clientId === userB))
  );
  if (legacyTherapistConn) {
    return true;
  }

  return false;
}

export function sanitizeAttachment(raw: unknown): ConnectAttachmentClient | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const name = String(obj.name || '').replace(/[\r\n<>]/g, '').trim().slice(0, 120);
  const mimeType = String(obj.mimeType || '').trim().toLowerCase();
  const sizeBytes = Number(obj.sizeBytes || 0);
  const summaryText = obj.summaryText ? String(obj.summaryText).trim().slice(0, 500) : undefined;
  const dataUrl = obj.dataUrl ? String(obj.dataUrl).trim() : undefined;

  if (!name || !SAFE_ATTACHMENT_MIMES.has(mimeType)) {
    return undefined;
  }
  if (sizeBytes < 0 || sizeBytes > MAX_ATTACHMENT_BYTES) {
    return undefined;
  }
  if (dataUrl) {
    if (!dataUrl.startsWith(`data:${mimeType};base64,`)) {
      return undefined;
    }
    if (dataUrl.length > MAX_ATTACHMENT_BYTES * 1.45) {
      return undefined;
    }
  }
  return { name, mimeType, sizeBytes, summaryText, dataUrl };
}

// =========================================================
// HYBRID AI + DETERMINISTIC COMMUNITY SIGNAL INTELLIGENCE
// =========================================================
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'been', 'will', 'your', 'about',
  'into', 'more', 'they', 'their', 'what', 'when', 'where', 'which', 'would', 'could', 'should',
  'some', 'many', 'most', 'need', 'needs', 'help', 'want', 'very', 'also', 'than', 'them', 'there',
  'here', 'just', 'like', 'only', 'make', 'able', 'near', 'around', 'students', 'people', 'kerala',
  'area', 'local', 'please', 'clearpath', 'community',
]);

function extractTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0d00-\u0d7f\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOP_WORDS.has(w));
}

function jaccardSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function buildHumanClusterTitle(items: CommunityContributionClient[]): { title: string; summary: string; keywords: string[] } {
  const freq = new Map<string, number>();
  for (const item of items) {
    const tokens = extractTokens(`${item.title} ${item.body}`);
    for (const tok of new Set(tokens)) {
      freq.set(tok, (freq.get(tok) || 0) + 1);
    }
  }
  const topKeywords = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word]) => word);

  const primaryCategory = items[0]?.categoryType || 'community_need';
  const catReadable: Record<string, string> = {
    community_need: 'Local Support Need',
    question: 'Community Questions',
    suggestion: 'Practical Suggestions',
    educational_resource: 'Learning & Resource Sharing',
    professional_insight: 'Professional Care Insights',
    programme_feedback: 'Programme Feedback',
    service_difficulty: 'Service Access Barriers',
    improvement_idea: 'System Improvements',
    initiative_proposal: 'Community Initiatives',
  };

  const title =
    items.length === 1
      ? items[0].title.slice(0, 68)
      : topKeywords.length >= 2
        ? `${catReadable[primaryCategory] || 'Community Topic'}: ${topKeywords.slice(0, 2).map(w => w[0].toUpperCase() + w.slice(1)).join(' & ')}`
        : items[0].title.slice(0, 68);

  const districts = Array.from(new Set(items.map(i => i.district).filter(Boolean)));
  const summary =
    items.length === 1
      ? items[0].body.slice(0, 180)
      : `Grouped ${items.length} related contributions across ${districts.join(', ') || 'Kerala'} focusing on ${topKeywords.slice(0, 3).join(', ') || 'shared community priorities'}.`;

  return { title, summary, keywords: topKeywords };
}

function computeTopicMetrics(
  topicId: string,
  title: string,
  originalAiTitle: string | undefined,
  humanRenamed: boolean,
  summary: string,
  keywords: string[],
  items: CommunityContributionClient[],
  actionRequests: ActionRequestClient[],
  source: 'gemini' | 'deterministic',
  aiExplanation: string,
  uncertaintyNote: string
): DiscoveredSignalTopicClient {
  const nowMs = Date.now();
  const sevenDaysMs = 7 * 86400000;
  const uniqueContributors = new Set(items.map(i => i.contributorId)).size;
  const totalContributions = items.length;
  const recentActivityCount = items.filter(i => nowMs - new Date(i.createdAt).getTime() <= sevenDaysMs).length;
  const verifiedEvidenceCount = items.filter(i => Boolean(i.verifiedEvidenceRef && i.verifiedEvidenceRef.trim())).length;
  const unresolvedRequestsCount = items.filter(i => !i.resolved).length;

  const relatedActions = actionRequests.filter(
    a => a.sourceTopicId === topicId || a.sourceContributionIds.some(cid => items.some(i => i.id === cid))
  );
  const outcomeScore = relatedActions.reduce((acc, act) => {
    if (act.outcomeEvaluation?.impactRating) return acc + act.outcomeEvaluation.impactRating;
    if (act.stage === 'completed' || act.stage === 'outcome_evaluated') return acc + 2;
    return acc;
  }, 0);

  // Guard against spam inflation: repeated submissions from 1 contributor have tightly capped weight compared to unique contributors
  const cappedContributionWeight = Math.min(totalContributions, uniqueContributors * 2) * 0.5;
  const compositeRankScore = Number(
    (
      uniqueContributors * 4 +
      cappedContributionWeight +
      recentActivityCount * 2.5 +
      verifiedEvidenceCount * 2 +
      unresolvedRequestsCount * 2 +
      outcomeScore * 1.5
    ).toFixed(2)
  );
  const emergingScore = Number((recentActivityCount * 3 + uniqueContributors * 2).toFixed(2));
  const hasUncertainItems = items.some(i => i.needsHumanReview || (i.aiConfidence !== undefined && i.aiConfidence < 0.72));
  const lastUpdatedAt = items.reduce(
    (latest, item) => (item.updatedAt > latest ? item.updatedAt : latest),
    items[0]?.updatedAt || new Date().toISOString()
  );

  return {
    id: topicId,
    title,
    originalAiTitle,
    humanRenamed,
    summary,
    keywords,
    contributionIds: items.map(i => i.id),
    relatedTopicIds: [],
    uniqueContributorCount: uniqueContributors,
    totalContributions,
    recentActivityCount,
    verifiedEvidenceCount,
    unresolvedRequestsCount,
    outcomeScore,
    compositeRankScore,
    emergingScore,
    hasUncertainItems,
    aiExplanation,
    uncertaintyNote,
    source,
    status: 'active',
    lastUpdatedAt,
  };
}

export async function rebuildCommunitySignalIntelligence(
  db: ClearPathDatabase,
  ai: GoogleGenAI | null
): Promise<DiscoveredSignalTopicClient[]> {
  // STRICT BOUNDARY: Only analyze contributions explicitly shared for 'community_review'
  const validContributions = db.communityContributions.filter(
    c => c.visibility === 'community_review' && (c.title.trim().length > 0 || c.body.trim().length > 0)
  );

  if (validContributions.length === 0) {
    db.discoveredSignalTopics = [];
    return [];
  }

  // Index existing human-renamed or manual override topics so human edits are NEVER wiped
  const existingTopicsById = new Map(db.discoveredSignalTopics.map(t => [t.id, t]));
  const clusters = new Map<string, CommunityContributionClient[]>();

  // First honor human overrides
  const unclustered: CommunityContributionClient[] = [];
  for (const c of validContributions) {
    if (c.humanOverriddenTopicId) {
      const list = clusters.get(c.humanOverriddenTopicId) || [];
      list.push(c);
      clusters.set(c.humanOverriddenTopicId, list);
    } else {
      unclustered.push(c);
    }
  }

  // Deterministic semantic clustering on remaining contributions
  const clusterTokens = new Map<string, string[]>();
  for (const [cid, list] of clusters.entries()) {
    clusterTokens.set(cid, extractTokens(list.map(x => `${x.title} ${x.body}`).join(' ')));
  }

  for (const item of unclustered) {
    const tokens = extractTokens(`${item.title} ${item.body}`);
    let bestClusterId: string | null = null;
    let bestScore = 0;

    for (const [cid, cTokens] of clusterTokens.entries()) {
      const sim = jaccardSimilarity(tokens, cTokens);
      if (sim > bestScore) {
        bestScore = sim;
        bestClusterId = cid;
      }
    }

    if (bestClusterId && bestScore >= 0.24) {
      const list = clusters.get(bestClusterId) || [];
      list.push(item);
      clusters.set(bestClusterId, list);
      clusterTokens.set(bestClusterId, Array.from(new Set([...(clusterTokens.get(bestClusterId) || []), ...tokens])));
      item.topicClusterId = bestClusterId;
      item.aiConfidence = Number(Math.min(0.95, 0.55 + bestScore).toFixed(2));
      item.needsHumanReview = item.aiConfidence < 0.72;
      item.aiRationale = `Grouped by ${Math.round(bestScore * 100)}% keyword overlap with active topic contributions.`;
    } else {
      // Reuse prior topicClusterId if valid and not already holding unrelated items
      const candidateId =
        item.topicClusterId && existingTopicsById.has(item.topicClusterId)
          ? item.topicClusterId
          : makeId('topic');
      clusters.set(candidateId, [item]);
      clusterTokens.set(candidateId, tokens);
      item.topicClusterId = candidateId;
      item.aiConfidence = tokens.length >= 3 ? 0.78 : 0.58;
      item.needsHumanReview = item.aiConfidence < 0.72;
      item.aiRationale =
        tokens.length >= 3
          ? 'Identified as a distinct emerging topic from contribution text.'
          : 'Short or ambiguous description — flagged for human review.';
    }
  }

  // Build deterministic topics (excluding any empty clusters)
  const rawTopics: DiscoveredSignalTopicClient[] = [];
  for (const [topicId, items] of clusters.entries()) {
    if (items.length === 0) continue;
    const prev = existingTopicsById.get(topicId);
    const meta = buildHumanClusterTitle(items);
    const title = prev?.humanRenamed ? prev.title : meta.title;
    const originalAiTitle = prev?.humanRenamed ? (prev.originalAiTitle || meta.title) : meta.title;
    const humanRenamed = Boolean(prev?.humanRenamed);
    const topic = computeTopicMetrics(
      topicId,
      title,
      originalAiTitle,
      humanRenamed,
      meta.summary,
      meta.keywords,
      items,
      db.actionRequests,
      'deterministic',
      `Formed strictly from ${items.length} real community review contributions (${new Set(items.map(i => i.contributorId)).size} unique contributors).`,
      items.some(i => i.needsHumanReview)
        ? 'Some contributions are brief or cross-cutting; please verify topic boundary before formal action.'
        : 'Confidence is steady; community builders can still rename, merge, or reclassify anytime.'
    );
    if (prev?.mergedFromTitles) topic.mergedFromTitles = prev.mergedFromTitles;
    rawTopics.push(topic);
  }

  // Optionally enrich cluster titles & explanations via Gemini if available & <= 20 clusters
  if (ai && rawTopics.length > 0 && rawTopics.length <= 20) {
    try {
      const digest = rawTopics.map(t => {
        const snippets = validContributions
          .filter(c => t.contributionIds.includes(c.id))
          .slice(0, 4)
          .map(c => `[${c.categoryType} | ${c.district}] ${c.title}: ${c.body.slice(0, 140)}`)
          .join(' ; ');
        return { topicId: t.id, currentTitle: t.title, humanRenamed: Boolean(t.humanRenamed), snippets };
      });

      const resp = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Refine topic names, plain-English summaries, rationale, and uncertainty notes for these dynamically grouped community contributions. Do NOT invent any topics or numbers. Keep humanRenamed titles unchanged.\n${JSON.stringify(digest)}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You are ClearPath Community Signal Analyst. Write plain, everyday 9th-grade readable topic titles (max 7 words) and short grounded summaries strictly reflecting the supplied contribution snippets. Always note genuine uncertainty where inputs are sparse.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  topicId: { type: Type.STRING },
                  title: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  aiExplanation: { type: Type.STRING },
                  uncertaintyNote: { type: Type.STRING },
                  uncertain: { type: Type.BOOLEAN },
                },
                required: ['topicId', 'title', 'summary', 'aiExplanation', 'uncertaintyNote', 'uncertain'],
              },
            },
          },
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Signal Gemini timeout')), 6500)),
      ]);

      const refined = JSON.parse((resp.text ?? '[]').trim()) as Array<{
        topicId: string;
        title: string;
        summary: string;
        aiExplanation: string;
        uncertaintyNote: string;
        uncertain: boolean;
      }>;
      const byId = new Map(refined.map(r => [r.topicId, r]));
      for (const topic of rawTopics) {
        const r = byId.get(topic.id);
        if (!r) continue;
        if (!topic.humanRenamed && r.title.trim()) {
          topic.originalAiTitle = topic.originalAiTitle || topic.title;
          topic.title = r.title.trim().slice(0, 80);
        }
        if (r.summary.trim()) topic.summary = r.summary.trim();
        if (r.aiExplanation.trim()) topic.aiExplanation = r.aiExplanation.trim();
        if (r.uncertaintyNote.trim()) topic.uncertaintyNote = r.uncertaintyNote.trim();
        if (r.uncertain) topic.hasUncertainItems = true;
        topic.source = 'gemini';
      }
    } catch {
      // Deterministic signal ranking already populated cleanly
    }
  }

  // Link related topics by keyword overlap
  for (const t of rawTopics) {
    t.relatedTopicIds = rawTopics
      .filter(other => other.id !== t.id && jaccardSimilarity(t.keywords, other.keywords) >= 0.15)
      .slice(0, 3)
      .map(other => other.id);
  }

  rawTopics.sort((a, b) => b.compositeRankScore - a.compositeRankScore);
  db.discoveredSignalTopics = rawTopics;
  return rawTopics;
}

export async function generateActionRoutingRecommendation(
  request: ActionRequestClient,
  linkedContributions: CommunityContributionClient[],
  ai: GoogleGenAI | null
): Promise<ActionRequestClient['aiRoutingSuggestion'] & { aiClassification: string }> {
  const textSample = `${request.title} ${request.description} ${linkedContributions.map(c => `${c.categoryType} ${c.title} ${c.body}`).join(' ')}`.toLowerCase();

  let recommendedRole: WorkspaceRoleTag = 'community';
  let aiClassification = 'Community Programme & Awareness Need';
  if (textSample.includes('clinic') || textSample.includes('doctor') || textSample.includes('counsel') || textSample.includes('therapist') || textSample.includes('hospital')) {
    recommendedRole = 'therapist';
    aiClassification = 'Clinical Care & Referral Access';
  } else if (textSample.includes('parent') || textSample.includes('family') || textSample.includes('spouse') || textSample.includes('supporter')) {
    recommendedRole = 'supporter';
    aiClassification = 'Family & Supporter Guidance Need';
  } else if (textSample.includes('school') || textSample.includes('student') || textSample.includes('college') || textSample.includes('lesson') || textSample.includes('myth')) {
    recommendedRole = 'learner';
    aiClassification = 'Student & Prevention Education Need';
  }

  const fallback = {
    aiClassification,
    recommendedStakeholderRole: recommendedRole,
    proposedSteps: [
      'Confirm scope and district need with local community organizer',
      'Assign a named coordinator and target completion date',
      'Publish verified helpline or educational follow-up and evaluate attendance/clarity',
    ],
    rationale: `Routed to ${recommendedRole} leadership based on keywords and ${linkedContributions.length} linked source contribution(s).`,
    uncertaintyNote:
      linkedContributions.length < 2
        ? 'Only 1 source contribution attached so far; human coordinator should confirm local urgency before assigning resources.'
        : 'Recommendation is advisory only — requires human review before assigning tasks.',
    requiresHumanApproval: true as const,
  };

  if (!ai) return fallback;

  try {
    const resp = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Action request: "${request.title}" — ${request.description}. Origin workspace: ${request.originWorkspace}. District: ${request.district || 'Kerala'}. Linked contributions (${linkedContributions.length}): ${linkedContributions.slice(0, 4).map(c => c.title).join('; ')}.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are ClearPath Coordination Planner. Classify the request, recommend ONE primary stakeholder role (community, therapist, supporter, learner, or personal), propose 3 realistic human-verifiable steps, explain your reasoning plainly, and state uncertainty honestly. Never imply automated clinical authority.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              aiClassification: { type: Type.STRING },
              recommendedStakeholderRole: { type: Type.STRING },
              proposedSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
              rationale: { type: Type.STRING },
              uncertaintyNote: { type: Type.STRING },
            },
            required: ['aiClassification', 'recommendedStakeholderRole', 'proposedSteps', 'rationale', 'uncertaintyNote'],
          },
        },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Action routing timeout')), 6000)),
    ]);

    const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
      aiClassification?: string;
      recommendedStakeholderRole?: string;
      proposedSteps?: string[];
      rationale?: string;
      uncertaintyNote?: string;
    };
    const safeRole = normalizeWorkspaceRole(parsed.recommendedStakeholderRole, undefined);
    return {
      aiClassification: String(parsed.aiClassification || fallback.aiClassification),
      recommendedStakeholderRole: safeRole,
      proposedSteps:
        Array.isArray(parsed.proposedSteps) && parsed.proposedSteps.length > 0
          ? parsed.proposedSteps.slice(0, 4).map(String)
          : fallback.proposedSteps,
      rationale: String(parsed.rationale || fallback.rationale),
      uncertaintyNote: String(parsed.uncertaintyNote || fallback.uncertaintyNote),
      requiresHumanApproval: true,
    };
  } catch {
    return fallback;
  }
}
