import type { NextFunction, Request, Response, Router } from 'express';
import type { GoogleGenAI } from '@google/genai';
import type {
  ActionRequestClient,
  ActionRequestStage,
  CommunityContributionClient,
  ConnectMessageClient,
  ConnectThreadClient,
  ContributionCategoryType,
  ContributionVisibility,
  CoordinationConnectionClient,
  CoordinationDirectoryParticipant,
  CoordinationScopeKey,
  WorkspaceRoleTag,
} from '../src/types/index.ts';
import type { AccountRole, ClearPathDatabase, ServerUser } from './store.ts';
import { loadDb, makeId, saveDb } from './store.ts';
import {
  generateActionRoutingRecommendation,
  hasAcceptedCoordinationConnection,
  normalizeWorkspaceRole,
  rebuildCommunitySignalIntelligence,
  sanitizeAttachment,
  sanitizeScopes,
  validateRelationshipRequest,
} from './coordinationEngine.ts';
import type { RealtimeEmitOptions } from './apiRoutes.ts';

interface AuthedRequest extends Request {
  authUser?: ServerUser;
  authToken?: string;
}

interface CoordinationDeps {
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireRole: (roles: AccountRole[]) => (req: AuthedRequest, res: Response, next: NextFunction) => void;
  emitRealtimeEvent: (options: RealtimeEmitOptions) => void;
  getGeminiClient: () => GoogleGenAI | null;
  recordActorAudit: (
    db: ClearPathDatabase,
    actor: Pick<ServerUser, 'id' | 'role' | 'username' | 'name'>,
    action: string,
    targetType: string,
    targetId: string,
    section: string,
    detail: string
  ) => unknown;
}

const VALID_CONTRIBUTION_CATEGORIES = new Set<ContributionCategoryType>([
  'community_need',
  'question',
  'suggestion',
  'educational_resource',
  'professional_insight',
  'programme_feedback',
  'service_difficulty',
  'improvement_idea',
  'initiative_proposal',
]);

const VALID_VISIBILITIES = new Set<ContributionVisibility>([
  'private',
  'selected_participants',
  'community_review',
]);

const ACTION_STAGES: ActionRequestStage[] = [
  'submitted',
  'classified',
  'human_reviewed',
  'action_proposed',
  'assigned',
  'in_progress',
  'completed',
  'outcome_evaluated',
];

function isCommunityOperator(user: ServerUser): boolean {
  return (
    user.role === 'community' ||
    user.workspaceRole === 'community' ||
    user.role === 'admin'
  );
}

function threadHasActiveConsent(db: ClearPathDatabase, thread: ConnectThreadClient, actorId: string): boolean {
  if (!thread.participantIds.includes(actorId)) return false;
  const others = thread.participantIds.filter(id => id !== actorId);
  if (others.length === 0) return false;
  if (thread.threadType === 'direct') {
    return others.every(otherId => hasAcceptedCoordinationConnection(db, actorId, otherId, 'direct_messages'));
  }
  // For shared_space: creator or participant must have at least one active accepted connection inside the space
  return others.some(otherId => hasAcceptedCoordinationConnection(db, actorId, otherId));
}

export function registerCoordinationRoutes(router: Router, deps: CoordinationDeps) {
  const { requireAuth, emitRealtimeEvent, getGeminiClient, recordActorAudit } = deps;

  // =========================================================
  // A. WORKSPACE ROLE SYNC & SAFE COORDINATION DIRECTORY
  // =========================================================
  router.put('/auth/workspace-role', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const requested = normalizeWorkspaceRole(req.body?.workspaceRole, user.role);
    // Security: only verified/standard therapist accounts may hold 'therapist' workspaceRole
    if (requested === 'therapist' && user.role !== 'therapist') {
      return res.status(403).json({ error: 'Only registered therapist accounts may select the therapist workspace.' });
    }
    if (user.role === 'admin') {
      return res.status(403).json({ error: 'Administrative accounts do not participate in public workspaces.' });
    }

    const db = loadDb();
    const target = db.users.find(u => u.id === user.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    target.workspaceRole = requested;
    target.updatedAt = new Date().toISOString();
    saveDb(db);
    emitRealtimeEvent({
      event: 'directory:updated',
      payload: { userId: target.id, workspaceRole: requested },
      broadcastAll: true,
    });
    return res.json({ workspaceRole: requested });
  });

  router.get('/coordination/directory', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const query = String(req.query?.q || '').trim().toLowerCase();
    const workspaceFilter = String(req.query?.workspace || 'all').trim();
    const db = loadDb();

    const participants: CoordinationDirectoryParticipant[] = db.users
      .filter(u => {
        if (u.id === actor.id) return false;
        if (u.role === 'admin') return false;
        if (u.verificationStatus === 'suspended') return false;
        if (u.role === 'therapist' && u.verificationStatus !== 'approved') return false;
        // Skip synthetic starter demo clients and offline therapist stubs so only real accounts stay in directory
        if (
          u.id.startsWith('cli_arjun_') ||
          u.id.startsWith('cli_meera_') ||
          u.id.startsWith('cli-')
        ) {
          return false;
        }
        const wRole = normalizeWorkspaceRole(u.workspaceRole, u.role);
        if (workspaceFilter !== 'all' && wRole !== workspaceFilter) return false;
        if (query) {
          const hay = `${u.name} ${u.username} ${u.district || ''} ${u.specialization || ''} ${u.institution || ''} ${wRole}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
      .slice(0, 100)
      .map(u => ({
        id: u.id,
        username: u.username,
        name: u.name,
        accountRole: u.role === 'therapist' ? 'therapist' : u.role === 'community' ? 'community' : 'user',
        workspaceRole: normalizeWorkspaceRole(u.workspaceRole, u.role),
        district: u.district,
        specialization: u.specialization,
        institution: u.institution,
        verificationStatus: u.verificationStatus,
      }));

    res.json({ participants });
  });

  // =========================================================
  // B. CONSENT-CONTROLLED CONNECTIONS
  // =========================================================
  router.get('/coordination/connections', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();

    const validUserIds = new Set(
      db.users
        .filter(
          u =>
            u.role !== 'admin' &&
            u.verificationStatus !== 'suspended' &&
            !u.id.startsWith('cli_arjun_') &&
            !u.id.startsWith('cli_meera_')
        )
        .map(u => u.id)
    );

    const connections = db.coordinationConnections
      .filter(
        c =>
          (c.requesterId === actor.id || c.recipientId === actor.id) &&
          validUserIds.has(c.requesterId) &&
          validUserIds.has(c.recipientId)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    // Also include active real patient <-> therapist connections if not already duplicated
    const legacyCompatible: CoordinationConnectionClient[] = db.connections
      .filter(
        c =>
          c.status === 'accepted' &&
          (c.clientId === actor.id || c.therapistId === actor.id) &&
          !c.clientId.startsWith('cli_arjun_') &&
          !c.clientId.startsWith('cli_meera_') &&
          !c.clientId.startsWith('cli-') &&
          validUserIds.has(c.clientId) &&
          validUserIds.has(c.therapistId)
      )
      .filter(
        lc =>
          !connections.some(
            cc =>
              cc.status === 'accepted' &&
              ((cc.requesterId === lc.clientId && cc.recipientId === lc.therapistId) ||
                (cc.requesterId === lc.therapistId && cc.recipientId === lc.clientId))
          )
      )
      .map(lc => ({
        id: `legacy-${lc.id}`,
        requesterId: lc.clientId,
        requesterName: lc.clientName,
        requesterWorkspace: 'personal',
        recipientId: lc.therapistId,
        recipientName: lc.therapistName,
        recipientWorkspace: 'therapist',
        relationshipType: 'recover_therapist',
        purpose: 'Active Care & Therapy Support Connection',
        status: 'accepted',
        sharedScopes: [
          'direct_messages',
          'shared_goals',
          'followup_schedule',
          'assigned_tasks',
          'approved_updates',
          'progress_summaries',
        ],
        requestedScopes: [
          'direct_messages',
          'shared_goals',
          'followup_schedule',
          'assigned_tasks',
          'approved_updates',
          'progress_summaries',
        ],
        createdAt: lc.createdAt,
        respondedAt: lc.consentGrantedAt,
      }));

    res.json({
      connections: [...connections, ...legacyCompatible],
    });
  });

  router.post('/coordination/connections/request', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const recipientId = String(req.body?.recipientId || '').trim();
    const purpose = String(req.body?.purpose || '').trim();
    const programmeId = req.body?.programmeId ? String(req.body.programmeId).trim() : undefined;
    const requestedRelType = req.body?.relationshipType;
    const requesterWorkspace = normalizeWorkspaceRole(req.body?.requesterWorkspace || actor.workspaceRole, actor.role);

    if (!recipientId || purpose.length < 4) {
      return res.status(400).json({ error: 'Recipient and a clear purpose (min 4 characters) are required.' });
    }

    const db = loadDb();
    const recipient = db.users.find(u => u.id === recipientId);
    if (!recipient) {
      return res.status(404).json({ error: 'Requested participant account was not found.' });
    }

    const recipientWorkspace = normalizeWorkspaceRole(req.body?.recipientWorkspace || recipient.workspaceRole, recipient.role);
    const validation = validateRelationshipRequest(
      db,
      actor,
      requesterWorkspace,
      recipient,
      recipientWorkspace,
      requestedRelType,
      programmeId
    );
    if (validation.ok === false) {
      return res.status(403).json({ error: validation.error });
    }

    const existingActiveOrPending = db.coordinationConnections.find(
      c =>
        (c.status === 'pending' || c.status === 'accepted') &&
        ((c.requesterId === actor.id && c.recipientId === recipient.id) ||
          (c.requesterId === recipient.id && c.recipientId === actor.id)) &&
        c.relationshipType === validation.relationshipType
    );
    if (existingActiveOrPending) {
      return res.status(409).json({
        error:
          existingActiveOrPending.status === 'accepted'
            ? 'You already have an active connection for this relationship.'
            : 'A pending connection request already exists between you two.',
        connection: existingActiveOrPending,
      });
    }

    const scopes = sanitizeScopes(req.body?.requestedScopes, validation.relationshipType);
    const progObj = programmeId ? db.programmes.find(p => p.id === programmeId) : undefined;
    const now = new Date().toISOString();

    const record: CoordinationConnectionClient = {
      id: makeId('ccon'),
      requesterId: actor.id,
      requesterName: actor.name,
      requesterUsername: actor.username,
      requesterWorkspace,
      recipientId: recipient.id,
      recipientName: recipient.name,
      recipientUsername: recipient.username,
      recipientWorkspace,
      relationshipType: validation.relationshipType,
      purpose: purpose.slice(0, 280),
      programmeId,
      programmeTitle: progObj?.title,
      status: 'pending',
      requestedScopes: scopes,
      sharedScopes: [],
      createdAt: now,
    };

    db.coordinationConnections.unshift(record);
    recordActorAudit(
      db,
      actor,
      'COORDINATION_CONNECTION_REQUESTED',
      'coordination_connection',
      record.id,
      'Coordination Network',
      `${actor.name} (${requesterWorkspace}) requested ${validation.relationshipType} connection with ${recipient.name} (${recipientWorkspace})`
    );
    saveDb(db);

    emitRealtimeEvent({
      event: 'coordination:updated',
      payload: { connectionId: record.id, status: record.status },
      targetUserIds: [actor.id, recipient.id],
    });
    emitRealtimeEvent({
      event: 'notification:new',
      payload: { title: 'New connection request', fromName: actor.name },
      targetUserIds: [recipient.id],
    });

    return res.status(201).json({ connection: record });
  });

  router.post('/coordination/connections/:id/respond', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const decision = String(req.body?.decision || '').trim();
    if (decision !== 'accept' && decision !== 'reject') {
      return res.status(400).json({ error: 'Decision must be "accept" or "reject".' });
    }

    const db = loadDb();
    const conn = db.coordinationConnections.find(c => c.id === req.params.id);
    if (!conn) return res.status(404).json({ error: 'Connection request not found.' });
    if (conn.recipientId !== actor.id) {
      return res.status(403).json({ error: 'Only the invited recipient can respond to this request.' });
    }
    if (conn.status !== 'pending') {
      return res.status(400).json({ error: `Connection request is already ${conn.status}.` });
    }

    const now = new Date().toISOString();
    conn.status = decision === 'accept' ? 'accepted' : 'rejected';
    conn.respondedAt = now;
    if (decision === 'accept') {
      const chosenScopes = req.body?.sharedScopes
        ? sanitizeScopes(req.body.sharedScopes, conn.relationshipType)
        : conn.requestedScopes;
      conn.sharedScopes = chosenScopes;
    }

    recordActorAudit(
      db,
      actor,
      decision === 'accept' ? 'COORDINATION_CONNECTION_ACCEPTED' : 'COORDINATION_CONNECTION_REJECTED',
      'coordination_connection',
      conn.id,
      'Coordination Network',
      `${actor.name} ${decision}ed ${conn.relationshipType} connection with ${conn.requesterName}`
    );
    saveDb(db);

    emitRealtimeEvent({
      event: 'coordination:updated',
      payload: { connectionId: conn.id, status: conn.status },
      targetUserIds: [conn.requesterId, conn.recipientId],
    });

    return res.json({ connection: conn });
  });

  router.put('/coordination/connections/:id/scopes', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();
    const conn = db.coordinationConnections.find(c => c.id === req.params.id);
    if (!conn) return res.status(404).json({ error: 'Connection not found.' });
    if (conn.requesterId !== actor.id && conn.recipientId !== actor.id) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    if (conn.status !== 'accepted') {
      return res.status(400).json({ error: 'Only accepted connections can update sharing scopes.' });
    }

    // Strict rule: When a Recover user ('personal') is part of the connection, ONLY the Recover user controls what is shared
    const recoverParticipantId =
      conn.requesterWorkspace === 'personal'
        ? conn.requesterId
        : conn.recipientWorkspace === 'personal'
          ? conn.recipientId
          : null;
    if (recoverParticipantId && actor.id !== recoverParticipantId) {
      return res.status(403).json({
        error: 'Recover individuals hold exclusive control over their sharing permissions.',
      });
    }

    const nextScopes = sanitizeScopes(req.body?.sharedScopes, conn.relationshipType);
    conn.sharedScopes = nextScopes;
    recordActorAudit(
      db,
      actor,
      'COORDINATION_SCOPES_UPDATED',
      'coordination_connection',
      conn.id,
      'Coordination Network',
      `${actor.name} updated sharing scopes to [${nextScopes.join(', ')}]`
    );
    saveDb(db);

    emitRealtimeEvent({
      event: 'coordination:updated',
      payload: { connectionId: conn.id, sharedScopes: conn.sharedScopes },
      targetUserIds: [conn.requesterId, conn.recipientId],
    });

    return res.json({ connection: conn });
  });

  router.post('/coordination/connections/:id/revoke', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();

    if (req.params.id.startsWith('legacy-')) {
      const legacyId = req.params.id.slice('legacy-'.length);
      const lc = db.connections.find(c => c.id === legacyId);
      if (!lc) return res.status(404).json({ error: 'Connection not found.' });
      if (lc.clientId !== actor.id && lc.therapistId !== actor.id) {
        return res.status(403).json({ error: 'Only participants in the connection can revoke it.' });
      }
      const now = new Date().toISOString();
      lc.status = 'revoked';
      lc.revokedAt = now;
      db.permissionGrants.forEach(g => {
        if (g.connectionId === lc.id && !g.revokedAt) {
          g.revokedAt = now;
        }
      });
      recordActorAudit(
        db,
        actor,
        'COORDINATION_CONNECTION_REVOKED',
        'connection',
        lc.id,
        'Coordination Network',
        `${actor.name} disconnected patient-therapist link`
      );
      saveDb(db);
      emitRealtimeEvent({
        event: 'coordination:updated',
        payload: { connectionId: req.params.id, status: 'revoked' },
        targetUserIds: [lc.clientId, lc.therapistId],
      });
      return res.json({ connection: { id: req.params.id, status: 'revoked', revokedAt: now } });
    }

    const conn = db.coordinationConnections.find(c => c.id === req.params.id);
    if (!conn) return res.status(404).json({ error: 'Connection not found.' });
    if (conn.requesterId !== actor.id && conn.recipientId !== actor.id) {
      return res.status(403).json({ error: 'Only participants in the connection can revoke it.' });
    }
    if (conn.status === 'revoked') {
      return res.json({ connection: conn });
    }

    conn.status = 'revoked';
    conn.sharedScopes = [];
    conn.revokedAt = new Date().toISOString();
    conn.revokedBy = actor.id;
    conn.revokedReason = req.body?.reason ? String(req.body.reason).slice(0, 200) : 'Revoked by participant';

    recordActorAudit(
      db,
      actor,
      'COORDINATION_CONNECTION_REVOKED',
      'coordination_connection',
      conn.id,
      'Coordination Network',
      `${actor.name} revoked ${conn.relationshipType} connection`
    );
    saveDb(db);

    emitRealtimeEvent({
      event: 'coordination:updated',
      payload: { connectionId: conn.id, status: 'revoked' },
      targetUserIds: [conn.requesterId, conn.recipientId],
    });

    return res.json({ connection: conn });
  });

  // =========================================================
  // C. CLEARPATH CONNECT (DIRECT MESSAGING & SHARED SPACES)
  // =========================================================
  router.get('/connect/threads', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();

    const threads = db.connectThreads
      .filter(t => t.participantIds.includes(actor.id))
      .map(t => {
        const msgs = db.connectMessages.filter(m => m.threadId === t.id);
        const lastMessage = msgs.length > 0 ? msgs[msgs.length - 1] : null;
        const unreadCount = msgs.filter(
          m => m.senderId !== actor.id && !m.readByUserIds.includes(actor.id)
        ).length;
        return {
          ...t,
          unreadCount,
          lastMessage,
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const totalUnread = threads.reduce((sum, t) => {
      if (t.controlsByUser?.[actor.id]?.muted || t.controlsByUser?.[actor.id]?.archived) return sum;
      return sum + (t.unreadCount || 0);
    }, 0);

    res.json({ threads, totalUnread });
  });

  router.post('/connect/threads/direct', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const peerId = String(req.body?.peerId || '').trim();
    if (!peerId || peerId === actor.id) {
      return res.status(400).json({ error: 'Valid peer participant ID is required.' });
    }

    const db = loadDb();
    const peer = db.users.find(u => u.id === peerId);
    if (!peer) return res.status(404).json({ error: 'Participant not found.' });

    if (!hasAcceptedCoordinationConnection(db, actor.id, peer.id, 'direct_messages')) {
      return res.status(403).json({
        error: 'An accepted connection with direct messaging consent is required before starting a chat.',
      });
    }

    const existing = db.connectThreads.find(
      t =>
        t.threadType === 'direct' &&
        t.participantIds.length === 2 &&
        t.participantIds.includes(actor.id) &&
        t.participantIds.includes(peer.id)
    );
    if (existing) {
      return res.json({ thread: existing });
    }

    const now = new Date().toISOString();
    const actorWorkspace = normalizeWorkspaceRole(actor.workspaceRole, actor.role);
    const peerWorkspace = normalizeWorkspaceRole(peer.workspaceRole, peer.role);
    const matchingConns = db.coordinationConnections
      .filter(
        c =>
          c.status === 'accepted' &&
          ((c.requesterId === actor.id && c.recipientId === peer.id) ||
            (c.requesterId === peer.id && c.recipientId === actor.id))
      )
      .map(c => c.id);

    const thread: ConnectThreadClient = {
      id: makeId('cthr'),
      threadType: 'direct',
      participantIds: [actor.id, peer.id],
      participantMeta: {
        [actor.id]: { name: actor.name, username: actor.username, workspaceRole: actorWorkspace },
        [peer.id]: { name: peer.name, username: peer.username, workspaceRole: peerWorkspace },
      },
      connectionIds: matchingConns,
      sharedGoals: [],
      followUpSchedules: [],
      assignedTasks: [],
      approvedUpdates: [],
      progressSummaries: [],
      controlsByUser: {},
      createdById: actor.id,
      createdAt: now,
      updatedAt: now,
    };

    db.connectThreads.unshift(thread);
    saveDb(db);
    emitRealtimeEvent({
      event: 'connect:space_updated',
      payload: { threadId: thread.id, threadType: 'direct' },
      targetUserIds: [actor.id, peer.id],
    });

    return res.status(201).json({ thread });
  });

  router.post('/connect/threads/shared-space', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const title = String(req.body?.title || '').trim();
    const description = req.body?.description ? String(req.body.description).trim().slice(0, 300) : undefined;
    const rawIds = Array.isArray(req.body?.participantIds) ? req.body.participantIds.map(String) : [];
    const uniqueParticipantIds = Array.from(new Set([actor.id, ...rawIds.filter(Boolean)]));

    if (!title || title.length < 3) {
      return res.status(400).json({ error: 'Shared workspace title (min 3 characters) is required.' });
    }
    if (uniqueParticipantIds.length < 2) {
      return res.status(400).json({ error: 'Select at least one connected participant for a shared space.' });
    }

    const db = loadDb();
    const participantUsers: ServerUser[] = [];
    for (const uid of uniqueParticipantIds) {
      const found = db.users.find(u => u.id === uid);
      if (!found || found.role === 'admin') {
        return res.status(404).json({ error: `Participant "${uid}" is unavailable.` });
      }
      if (uid !== actor.id && !hasAcceptedCoordinationConnection(db, actor.id, uid)) {
        return res.status(403).json({
          error: `Accepted consent connection with ${found.name} is required before adding them to a shared space.`,
        });
      }
      participantUsers.push(found);
    }

    // Strict privacy check: if a Recover user ('personal') is inside this shared space with others,
    // verify the Recover user has an accepted connection with EVERY other member in that space!
    const recoverMember = participantUsers.find(
      u => normalizeWorkspaceRole(u.workspaceRole, u.role) === 'personal'
    );
    if (recoverMember) {
      for (const member of participantUsers) {
        if (member.id === recoverMember.id) continue;
        if (!hasAcceptedCoordinationConnection(db, recoverMember.id, member.id)) {
          return res.status(403).json({
            error: `Privacy guard: ${recoverMember.name} must directly accept ${member.name} before sharing a space.`,
          });
        }
      }
    }

    const now = new Date().toISOString();
    const participantMeta: ConnectThreadClient['participantMeta'] = {};
    for (const u of participantUsers) {
      participantMeta[u.id] = {
        name: u.name,
        username: u.username,
        workspaceRole: normalizeWorkspaceRole(u.workspaceRole, u.role),
      };
    }

    const thread: ConnectThreadClient = {
      id: makeId('cspace'),
      threadType: 'shared_space',
      title: title.slice(0, 120),
      description,
      programmeId: req.body?.programmeId ? String(req.body.programmeId) : undefined,
      participantIds: uniqueParticipantIds,
      participantMeta,
      connectionIds: [],
      sharedGoals: [],
      followUpSchedules: [],
      assignedTasks: [],
      approvedUpdates: [],
      progressSummaries: [],
      controlsByUser: {},
      createdById: actor.id,
      createdAt: now,
      updatedAt: now,
    };

    db.connectThreads.unshift(thread);
    recordActorAudit(
      db,
      actor,
      'SHARED_SPACE_CREATED',
      'connect_thread',
      thread.id,
      'ClearPath Connect',
      `${actor.name} created shared coordination space "${thread.title}" with ${uniqueParticipantIds.length} participants`
    );
    saveDb(db);

    emitRealtimeEvent({
      event: 'connect:space_updated',
      payload: { threadId: thread.id, threadType: 'shared_space' },
      targetUserIds: uniqueParticipantIds,
    });

    return res.status(201).json({ thread });
  });

  router.get('/connect/threads/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const searchQ = String(req.query?.q || '').trim().toLowerCase();
    const db = loadDb();
    const thread = db.connectThreads.find(t => t.id === req.params.id);
    if (!thread) return res.status(404).json({ error: 'Conversation thread not found.' });
    if (!thread.participantIds.includes(actor.id)) {
      return res.status(403).json({ error: 'You do not have permission to view this conversation.' });
    }

    let readChanged = false;
    let msgs = db.connectMessages.filter(m => m.threadId === thread.id);
    for (const m of msgs) {
      if (!m.deliveredToUserIds.includes(actor.id)) {
        m.deliveredToUserIds.push(actor.id);
        readChanged = true;
      }
      if (m.senderId !== actor.id && !m.readByUserIds.includes(actor.id)) {
        m.readByUserIds.push(actor.id);
        readChanged = true;
      }
    }
    if (readChanged) {
      saveDb(db);
      emitRealtimeEvent({
        event: 'connect:read',
        payload: { threadId: thread.id, readerId: actor.id },
        targetUserIds: thread.participantIds,
      });
    }

    if (searchQ) {
      msgs = msgs.filter(
        m =>
          m.text.toLowerCase().includes(searchQ) ||
          m.senderName.toLowerCase().includes(searchQ) ||
          (m.attachment?.name && m.attachment.name.toLowerCase().includes(searchQ))
      );
    }

    res.json({ thread, messages: msgs });
  });

  router.post('/connect/threads/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const text = String(req.body?.text || '').trim();
    const attachment = sanitizeAttachment(req.body?.attachment);

    if (!text && !attachment) {
      return res.status(400).json({ error: 'Message text or a valid safe attachment is required.' });
    }

    const db = loadDb();
    const thread = db.connectThreads.find(t => t.id === req.params.id);
    if (!thread) return res.status(404).json({ error: 'Conversation thread not found.' });
    if (!threadHasActiveConsent(db, thread, actor.id)) {
      return res.status(403).json({
        error: 'Consent connection is no longer active. Restore connection approval before sending messages.',
      });
    }

    if (attachment && thread.controlsByUser) {
      const blockedAttachments = Object.values(thread.controlsByUser).some(c => c.allowAttachments === false);
      if (blockedAttachments) {
        return res.status(403).json({ error: 'File attachments are disabled in this conversation settings.' });
      }
    }

    const now = new Date().toISOString();
    const msg: ConnectMessageClient = {
      id: makeId('cmsg'),
      threadId: thread.id,
      senderId: actor.id,
      senderName: actor.name,
      senderWorkspace: normalizeWorkspaceRole(actor.workspaceRole, actor.role),
      text: text.slice(0, 4000),
      attachment,
      deliveredToUserIds: [actor.id],
      readByUserIds: [actor.id],
      createdAt: now,
    };

    db.connectMessages.push(msg);
    thread.updatedAt = now;
    saveDb(db);

    const recipients = thread.participantIds.filter(id => id !== actor.id);
    emitRealtimeEvent({
      event: 'connect:message',
      payload: { threadId: thread.id, message: msg },
      targetUserIds: thread.participantIds,
    });
    if (recipients.length > 0) {
      emitRealtimeEvent({
        event: 'notification:new',
        payload: { threadId: thread.id, senderName: actor.name },
        targetUserIds: recipients,
      });
    }

    return res.status(201).json({ message: msg });
  });

  router.put('/connect/threads/:id/controls', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();
    const thread = db.connectThreads.find(t => t.id === req.params.id);
    if (!thread) return res.status(404).json({ error: 'Thread not found.' });
    if (!thread.participantIds.includes(actor.id)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const prev = thread.controlsByUser[actor.id] || {};
    thread.controlsByUser[actor.id] = {
      muted: typeof req.body?.muted === 'boolean' ? req.body.muted : prev.muted,
      archived: typeof req.body?.archived === 'boolean' ? req.body.archived : prev.archived,
      allowAttachments:
        typeof req.body?.allowAttachments === 'boolean' ? req.body.allowAttachments : prev.allowAttachments,
      updatedAt: new Date().toISOString(),
    };
    saveDb(db);
    emitRealtimeEvent({
      event: 'connect:space_updated',
      payload: { threadId: thread.id },
      targetUserIds: [actor.id],
    });
    return res.json({ controls: thread.controlsByUser[actor.id] });
  });

  router.post('/connect/threads/:id/space-items', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();
    const thread = db.connectThreads.find(t => t.id === req.params.id);
    if (!thread || thread.threadType !== 'shared_space') {
      return res.status(404).json({ error: 'Shared coordination space not found.' });
    }
    if (!threadHasActiveConsent(db, thread, actor.id)) {
      return res.status(403).json({ error: 'Active consent connection required to update this shared space.' });
    }

    const section = String(req.body?.section || '').trim();
    const now = new Date().toISOString();
    const actorWorkspace = normalizeWorkspaceRole(actor.workspaceRole, actor.role);

    if (section === 'shared_goals') {
      const title = String(req.body?.title || '').trim();
      if (!title) return res.status(400).json({ error: 'Goal title is required.' });
      thread.sharedGoals.unshift({
        id: makeId('sgoal'),
        title: title.slice(0, 180),
        status: 'active',
        ownerName: req.body?.ownerName ? String(req.body.ownerName) : actor.name,
        updatedAt: now,
      });
    } else if (section === 'followup_schedule') {
      const title = String(req.body?.title || '').trim();
      const date = String(req.body?.date || now.split('T')[0]).trim();
      if (!title) return res.status(400).json({ error: 'Follow-up title is required.' });
      thread.followUpSchedules.unshift({
        id: makeId('ssched'),
        title: title.slice(0, 180),
        date,
        time: req.body?.time ? String(req.body.time) : undefined,
        ownerName: actor.name,
        completed: false,
      });
    } else if (section === 'assigned_tasks') {
      const title = String(req.body?.title || '').trim();
      if (!title) return res.status(400).json({ error: 'Task title is required.' });
      thread.assignedTasks.unshift({
        id: makeId('stask'),
        title: title.slice(0, 180),
        assigneeName: req.body?.assigneeName ? String(req.body.assigneeName) : actor.name,
        dueDate: req.body?.dueDate ? String(req.body.dueDate) : undefined,
        completed: false,
      });
    } else if (section === 'approved_updates') {
      const summary = String(req.body?.summary || '').trim();
      if (!summary) return res.status(400).json({ error: 'Update summary is required.' });
      thread.approvedUpdates.unshift({
        id: makeId('supd'),
        authorId: actor.id,
        authorName: actor.name,
        authorWorkspace: actorWorkspace,
        summary: summary.slice(0, 500),
        approvedByRecover: actorWorkspace === 'personal',
        createdAt: now,
      });
    } else if (section === 'progress_summaries') {
      const summary = String(req.body?.summary || '').trim();
      if (!summary) return res.status(400).json({ error: 'Progress summary is required.' });
      thread.progressSummaries.unshift({
        id: makeId('sprog'),
        authorId: actor.id,
        authorName: actor.name,
        summary: summary.slice(0, 600),
        createdAt: now,
      });
    } else {
      return res.status(400).json({ error: 'Invalid shared space section.' });
    }

    thread.updatedAt = now;
    saveDb(db);
    emitRealtimeEvent({
      event: 'connect:space_updated',
      payload: { threadId: thread.id },
      targetUserIds: thread.participantIds,
    });
    return res.status(201).json({ thread });
  });

  router.patch('/connect/threads/:id/space-items', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();
    const thread = db.connectThreads.find(t => t.id === req.params.id);
    if (!thread || thread.threadType !== 'shared_space') {
      return res.status(404).json({ error: 'Shared coordination space not found.' });
    }
    if (!threadHasActiveConsent(db, thread, actor.id)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const section = String(req.body?.section || '').trim();
    const itemId = String(req.body?.itemId || '').trim();
    const now = new Date().toISOString();

    if (section === 'shared_goals') {
      const goal = thread.sharedGoals.find(g => g.id === itemId);
      if (!goal) return res.status(404).json({ error: 'Goal not found.' });
      goal.status = req.body?.status === 'completed' ? 'completed' : req.body?.status === 'planned' ? 'planned' : 'active';
      goal.updatedAt = now;
    } else if (section === 'followup_schedule') {
      const sched = thread.followUpSchedules.find(s => s.id === itemId);
      if (!sched) return res.status(404).json({ error: 'Schedule item not found.' });
      sched.completed = Boolean(req.body?.completed);
    } else if (section === 'assigned_tasks') {
      const task = thread.assignedTasks.find(t => t.id === itemId);
      if (!task) return res.status(404).json({ error: 'Task not found.' });
      task.completed = Boolean(req.body?.completed);
    } else if (section === 'approved_updates') {
      const upd = thread.approvedUpdates.find(u => u.id === itemId);
      if (!upd) return res.status(404).json({ error: 'Update not found.' });
      const actorWorkspace = normalizeWorkspaceRole(actor.workspaceRole, actor.role);
      if (actorWorkspace !== 'personal') {
        return res.status(403).json({ error: 'Only the Recover participant may mark updates as approved by Recover.' });
      }
      upd.approvedByRecover = Boolean(req.body?.approvedByRecover);
    } else {
      return res.status(400).json({ error: 'Unsupported section update.' });
    }

    thread.updatedAt = now;
    saveDb(db);
    emitRealtimeEvent({
      event: 'connect:space_updated',
      payload: { threadId: thread.id },
      targetUserIds: thread.participantIds,
    });
    return res.json({ thread });
  });

  // =========================================================
  // D. COMMUNITY CONTRIBUTION NETWORK
  // =========================================================
  router.get('/contributions', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const scope = String(req.query?.scope || 'accessible').trim();
    const db = loadDb();

    const canSeeCommunityReview =
      isCommunityOperator(actor) || actor.role === 'therapist';

    const items = db.communityContributions
      .filter(c => {
        if (c.contributorId === actor.id) return true;
        if (c.visibility === 'private') return false;
        if (c.visibility === 'selected_participants') {
          return c.selectedRecipientIds.includes(actor.id);
        }
        if (c.visibility === 'community_review') {
          if (scope === 'mine') return false;
          return canSeeCommunityReview || scope === 'community_review';
        }
        return false;
      })
      .map(c => {
        // Anonymize contributor name when shown in community_review if contributor is personal/learner unless same user
        if (
          c.visibility === 'community_review' &&
          c.contributorId !== actor.id &&
          (c.contributorWorkspace === 'personal' || c.contributorWorkspace === 'supporter')
        ) {
          return {
            ...c,
            contributorName: `${c.contributorWorkspace === 'personal' ? 'Recover Participant' : 'Supporter'} (${c.district})`,
          };
        }
        return c;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ contributions: items });
  });

  router.post('/contributions', requireAuth, async (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const rawCat = String(req.body?.categoryType || 'community_need').trim() as ContributionCategoryType;
    const rawVis = String(req.body?.visibility || 'private').trim() as ContributionVisibility;
    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();
    const district = String(req.body?.district || actor.district || 'Ernakulam').trim();

    if (!VALID_CONTRIBUTION_CATEGORIES.has(rawCat)) {
      return res.status(400).json({ error: 'Invalid contribution category.' });
    }
    if (!VALID_VISIBILITIES.has(rawVis)) {
      return res.status(400).json({ error: 'Invalid visibility option.' });
    }
    if (!title || title.length < 3 || !body || body.length < 5) {
      return res.status(400).json({ error: 'Contribution title and description are required.' });
    }

    const db = loadDb();
    let selectedRecipientIds: string[] = [];
    if (rawVis === 'selected_participants') {
      const rawRecipients: string[] = Array.isArray(req.body?.selectedRecipientIds)
        ? req.body.selectedRecipientIds.map(String)
        : [];
      selectedRecipientIds = rawRecipients.filter((rid: string) =>
        hasAcceptedCoordinationConnection(db, actor.id, rid)
      );
      if (selectedRecipientIds.length === 0) {
        return res.status(400).json({
          error: 'Choose at least one connected participant when sharing with selected participants.',
        });
      }
    }

    const now = new Date().toISOString();
    const workspaceRole = normalizeWorkspaceRole(req.body?.contributorWorkspace || actor.workspaceRole, actor.role);
    const contribution: CommunityContributionClient = {
      id: makeId('contrib'),
      contributorId: actor.id,
      contributorName: actor.name,
      contributorWorkspace: workspaceRole,
      categoryType: rawCat,
      title: title.slice(0, 140),
      body: body.slice(0, 2000),
      district,
      programmeId: req.body?.programmeId ? String(req.body.programmeId) : undefined,
      visibility: rawVis,
      selectedRecipientIds,
      verifiedEvidenceRef: req.body?.verifiedEvidenceRef ? String(req.body.verifiedEvidenceRef).slice(0, 240) : undefined,
      resolved: false,
      createdAt: now,
      updatedAt: now,
    };

    db.communityContributions.unshift(contribution);

    if (rawVis === 'community_review') {
      await rebuildCommunitySignalIntelligence(db, getGeminiClient());
    }

    recordActorAudit(
      db,
      actor,
      'CONTRIBUTION_SUBMITTED',
      'contribution',
      contribution.id,
      'Community Contribution Network',
      `Submitted ${rawCat} (${rawVis}): "${contribution.title}"`
    );
    saveDb(db);

    if (rawVis === 'selected_participants') {
      emitRealtimeEvent({
        event: 'contribution:created',
        payload: { contributionId: contribution.id, visibility: rawVis },
        targetUserIds: [actor.id, ...selectedRecipientIds],
      });
    } else if (rawVis === 'community_review') {
      emitRealtimeEvent({
        event: 'contribution:created',
        payload: { contributionId: contribution.id, visibility: rawVis },
        broadcastAll: true,
      });
      emitRealtimeEvent({
        event: 'signal:updated',
        payload: { count: db.discoveredSignalTopics.length },
        broadcastAll: true,
      });
    }

    return res.status(201).json({ contribution });
  });

  router.patch('/contributions/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();
    const contrib = db.communityContributions.find(c => c.id === req.params.id);
    if (!contrib) return res.status(404).json({ error: 'Contribution not found.' });

    const isOwner = contrib.contributorId === actor.id;
    const isCommunityReviewEditor = contrib.visibility === 'community_review' && isCommunityOperator(actor);
    if (!isOwner && !isCommunityReviewEditor) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    if (typeof req.body?.resolved === 'boolean') {
      contrib.resolved = req.body.resolved;
    }
    if (typeof req.body?.humanOverriddenTopicId === 'string' && isCommunityReviewEditor) {
      contrib.humanOverriddenTopicId = req.body.humanOverriddenTopicId || undefined;
      contrib.needsHumanReview = false;
    }
    if (typeof req.body?.needsHumanReview === 'boolean' && isCommunityReviewEditor) {
      contrib.needsHumanReview = req.body.needsHumanReview;
    }
    contrib.updatedAt = new Date().toISOString();

    if (contrib.visibility === 'community_review') {
      await rebuildCommunitySignalIntelligence(db, null);
    }
    saveDb(db);

    emitRealtimeEvent({
      event: 'signal:updated',
      payload: { contributionId: contrib.id },
      broadcastAll: true,
    });

    return res.json({ contribution: contrib });
  });

  // =========================================================
  // E. AI COMMUNITY SIGNAL INTELLIGENCE ENGINE
  // =========================================================
  router.get('/signals/topics', requireAuth, (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const publicContribs = db.communityContributions.filter(c => c.visibility === 'community_review');
    const activeTopics = db.discoveredSignalTopics.filter(
      t => t.status === 'active' && t.contributionIds.length > 0
    );

    const emergingNeeds = activeTopics.filter(t => t.emergingScore >= 4).slice(0, 5);
    const unresolvedCount = publicContribs.filter(c => !c.resolved).length;
    const verifiedResourceCount = publicContribs.filter(
      c => c.categoryType === 'educational_resource' || Boolean(c.verifiedEvidenceRef)
    ).length;

    res.json({
      topics: activeTopics,
      summary: {
        activeTopicsCount: activeTopics.length,
        totalContributions: publicContribs.length,
        uniqueContributors: new Set(publicContribs.map(c => c.contributorId)).size,
        unresolvedRequestsCount: unresolvedCount,
        verifiedResourceCount,
        emergingNeedsCount: emergingNeeds.length,
      },
      sourceContributions: publicContribs.map(c => ({
        ...c,
        contributorName:
          c.contributorWorkspace === 'personal' || c.contributorWorkspace === 'supporter'
            ? `${c.contributorWorkspace === 'personal' ? 'Recover Participant' : 'Supporter'} (${c.district})`
            : c.contributorName,
      })),
    });
  });

  router.post('/signals/analyze', requireAuth, async (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    if (!isCommunityOperator(actor) && actor.role !== 'therapist') {
      return res.status(403).json({ error: 'Only Community Builders or verified clinicians may trigger full signal analysis.' });
    }

    const db = loadDb();
    const topics = await rebuildCommunitySignalIntelligence(db, getGeminiClient());
    recordActorAudit(
      db,
      actor,
      'COMMUNITY_SIGNALS_ANALYZED',
      'signals',
      'all',
      'AI Signal Intelligence',
      `Analyzed community signals into ${topics.length} active discovered topic(s)`
    );
    saveDb(db);

    emitRealtimeEvent({
      event: 'signal:updated',
      payload: { count: topics.length },
      broadcastAll: true,
    });

    return res.json({ topics });
  });

  router.patch('/signals/topics/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    if (!isCommunityOperator(actor)) {
      return res.status(403).json({ error: 'Only Community Builders can rename, merge, or archive discovered topics.' });
    }

    const db = loadDb();
    const topic = db.discoveredSignalTopics.find(t => t.id === req.params.id);
    if (!topic) return res.status(404).json({ error: 'Discovered topic not found.' });

    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 3) {
      topic.originalAiTitle = topic.originalAiTitle || topic.title;
      topic.title = req.body.title.trim().slice(0, 90);
      topic.humanRenamed = true;
    }

    if (typeof req.body?.mergeIntoTopicId === 'string' && req.body.mergeIntoTopicId.trim()) {
      const targetTopic = db.discoveredSignalTopics.find(t => t.id === req.body.mergeIntoTopicId.trim());
      if (!targetTopic || targetTopic.id === topic.id) {
        return res.status(400).json({ error: 'Valid target topic ID required for merge.' });
      }
      // Move all contributions from `topic` into `targetTopic` via humanOverride
      for (const cid of topic.contributionIds) {
        const contrib = db.communityContributions.find(c => c.id === cid);
        if (contrib) {
          contrib.humanOverriddenTopicId = targetTopic.id;
          contrib.needsHumanReview = false;
        }
      }
      targetTopic.mergedFromTitles = Array.from(new Set([...(targetTopic.mergedFromTitles || []), topic.title]));
      await rebuildCommunitySignalIntelligence(db, null);
      recordActorAudit(
        db,
        actor,
        'SIGNAL_TOPICS_MERGED',
        'signal_topic',
        targetTopic.id,
        'AI Signal Intelligence',
        `${actor.name} merged topic "${topic.title}" into "${targetTopic.title}"`
      );
      saveDb(db);
      emitRealtimeEvent({ event: 'signal:updated', payload: { mergedInto: targetTopic.id }, broadcastAll: true });
      return res.json({ topics: db.discoveredSignalTopics });
    }

    if (req.body?.status === 'archived' || req.body?.status === 'active') {
      topic.status = req.body.status;
    }

    topic.lastUpdatedAt = new Date().toISOString();
    recordActorAudit(
      db,
      actor,
      'SIGNAL_TOPIC_OVERRIDDEN',
      'signal_topic',
      topic.id,
      'AI Signal Intelligence',
      `${actor.name} updated signal topic "${topic.title}"`
    );
    saveDb(db);
    emitRealtimeEvent({ event: 'signal:updated', payload: { topicId: topic.id }, broadcastAll: true });
    return res.json({ topic });
  });

  // =========================================================
  // F. 8-STAGE COORDINATION ACTION ENGINE
  // =========================================================
  router.get('/actions', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();
    const canViewAllCommunityActions = isCommunityOperator(actor) || actor.role === 'therapist';
    const actions = db.actionRequests
      .filter(a => canViewAllCommunityActions || a.createdById === actor.id || a.responsibleStakeholderId === actor.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    res.json({ actions });
  });

  router.post('/actions', requireAuth, async (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!title || title.length < 3 || !description || description.length < 5) {
      return res.status(400).json({ error: 'Action request title and description are required.' });
    }

    const db = loadDb();
    const now = new Date().toISOString();
    const originWorkspace = normalizeWorkspaceRole(req.body?.originWorkspace || actor.workspaceRole, actor.role);
    const sourceContributionIds = Array.isArray(req.body?.sourceContributionIds)
      ? req.body.sourceContributionIds.map(String)
      : [];
    const sourceTopicId = req.body?.sourceTopicId ? String(req.body.sourceTopicId) : undefined;

    const action: ActionRequestClient = {
      id: makeId('act'),
      title: title.slice(0, 140),
      description: description.slice(0, 1500),
      originWorkspace,
      district: req.body?.district ? String(req.body.district) : actor.district || 'Ernakulam',
      sourceContributionIds,
      sourceTopicId,
      reviewStatus: 'pending_review',
      stage: 'submitted',
      tasks: [],
      updates: [
        {
          id: makeId('aupd'),
          authorId: actor.id,
          authorName: actor.name,
          note: 'Action request submitted to Coordination Engine.',
          stageAtTime: 'submitted',
          createdAt: now,
        },
      ],
      createdById: actor.id,
      createdByName: actor.name,
      createdAt: now,
      updatedAt: now,
    };

    const linkedContribs = db.communityContributions.filter(c => sourceContributionIds.includes(c.id));
    for (const c of linkedContribs) {
      c.linkedActionRequestId = action.id;
    }

    // Automatically attach advisory AI routing suggestion (human review still required!)
    const rec = await generateActionRoutingRecommendation(action, linkedContribs, getGeminiClient());
    action.aiClassification = rec.aiClassification;
    action.aiRoutingSuggestion = {
      recommendedStakeholderRole: rec.recommendedStakeholderRole,
      proposedSteps: rec.proposedSteps,
      rationale: rec.rationale,
      uncertaintyNote: rec.uncertaintyNote,
      requiresHumanApproval: true,
    };
    action.stage = 'classified';
    action.updates.unshift({
      id: makeId('aupd'),
      authorId: 'clearpath-ai',
      authorName: 'ClearPath AI Planner',
      note: `Classified as "${rec.aiClassification}" (suggested role: ${rec.recommendedStakeholderRole}). Awaiting human review.`,
      stageAtTime: 'classified',
      createdAt: now,
    });

    db.actionRequests.unshift(action);
    recordActorAudit(
      db,
      actor,
      'ACTION_REQUEST_CREATED',
      'action_request',
      action.id,
      'Coordination Action Engine',
      `Created action request "${action.title}"`
    );
    saveDb(db);

    emitRealtimeEvent({ event: 'action:updated', payload: { actionId: action.id }, broadcastAll: true });
    return res.status(201).json({ action });
  });

  router.post('/actions/:id/ai-recommend', requireAuth, async (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();
    const action = db.actionRequests.find(a => a.id === req.params.id);
    if (!action) return res.status(404).json({ error: 'Action request not found.' });
    if (!isCommunityOperator(actor) && actor.role !== 'therapist' && action.createdById !== actor.id) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const linkedContribs = db.communityContributions.filter(c => action.sourceContributionIds.includes(c.id));
    const rec = await generateActionRoutingRecommendation(action, linkedContribs, getGeminiClient());
    action.aiClassification = rec.aiClassification;
    action.aiRoutingSuggestion = {
      recommendedStakeholderRole: rec.recommendedStakeholderRole,
      proposedSteps: rec.proposedSteps,
      rationale: rec.rationale,
      uncertaintyNote: rec.uncertaintyNote,
      requiresHumanApproval: true,
    };
    if (action.stage === 'submitted') {
      action.stage = 'classified';
    }
    action.updatedAt = new Date().toISOString();
    saveDb(db);
    emitRealtimeEvent({ event: 'action:updated', payload: { actionId: action.id }, broadcastAll: true });
    return res.json({ action });
  });

  router.patch('/actions/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = loadDb();
    const action = db.actionRequests.find(a => a.id === req.params.id);
    if (!action) return res.status(404).json({ error: 'Action request not found.' });

    const canManage =
      isCommunityOperator(actor) ||
      actor.role === 'therapist' ||
      action.createdById === actor.id ||
      action.responsibleStakeholderId === actor.id;
    if (!canManage) {
      return res.status(403).json({ error: 'Only authorized coordinators or assignees can update this action.' });
    }

    const now = new Date().toISOString();

    if (req.body?.reviewStatus === 'approved' || req.body?.reviewStatus === 'adjusted') {
      action.reviewStatus = req.body.reviewStatus;
      action.reviewedByName = actor.name;
      action.reviewedAt = now;
      if (action.stage === 'submitted' || action.stage === 'classified') {
        action.stage = 'human_reviewed';
      }
      // If AI proposed steps exist and tasks are empty, optionally seed tasks on human approval
      if (req.body?.adoptProposedSteps && action.tasks.length === 0 && action.aiRoutingSuggestion?.proposedSteps) {
        action.tasks = action.aiRoutingSuggestion.proposedSteps.map(step => ({
          id: makeId('atask'),
          title: step,
          completed: false,
        }));
        action.stage = 'action_proposed';
      }
    }

    if (typeof req.body?.responsibleStakeholderName === 'string' && req.body.responsibleStakeholderName.trim()) {
      action.responsibleStakeholderName = req.body.responsibleStakeholderName.trim();
      if (req.body?.responsibleStakeholderId) {
        action.responsibleStakeholderId = String(req.body.responsibleStakeholderId);
      }
      if (req.body?.responsibleStakeholderRole) {
        action.responsibleStakeholderRole = normalizeWorkspaceRole(req.body.responsibleStakeholderRole, undefined);
      }
      if (ACTION_STAGES.indexOf(action.stage) < ACTION_STAGES.indexOf('assigned')) {
        action.stage = 'assigned';
      }
    }

    if (typeof req.body?.stage === 'string' && ACTION_STAGES.includes(req.body.stage as ActionRequestStage)) {
      action.stage = req.body.stage as ActionRequestStage;
    }

    if (typeof req.body?.addTaskTitle === 'string' && req.body.addTaskTitle.trim()) {
      action.tasks.push({
        id: makeId('atask'),
        title: req.body.addTaskTitle.trim().slice(0, 180),
        assigneeName: req.body?.addTaskAssignee ? String(req.body.addTaskAssignee) : action.responsibleStakeholderName,
        dueDate: req.body?.addTaskDueDate ? String(req.body.addTaskDueDate) : undefined,
        completed: false,
      });
    }

    if (typeof req.body?.toggleTaskId === 'string') {
      const t = action.tasks.find(x => x.id === req.body.toggleTaskId);
      if (t) t.completed = !t.completed;
    }

    if (req.body?.outcomeEvaluation && typeof req.body.outcomeEvaluation === 'object') {
      const ev = req.body.outcomeEvaluation as Record<string, unknown>;
      action.outcomeEvaluation = {
        summary: String(ev.summary || '').trim().slice(0, 600),
        measurableResult: String(ev.measurableResult || '').trim().slice(0, 300),
        impactRating: Math.min(5, Math.max(1, Number(ev.impactRating || 4))),
        verifiedEvidenceNote: ev.verifiedEvidenceNote ? String(ev.verifiedEvidenceNote).slice(0, 240) : undefined,
        evaluatedBy: actor.name,
        evaluatedAt: now,
      };
      action.stage = 'outcome_evaluated';
      // Mark source contributions resolved and refresh topic outcomes
      for (const cid of action.sourceContributionIds) {
        const contrib = db.communityContributions.find(c => c.id === cid);
        if (contrib) contrib.resolved = true;
      }
      await rebuildCommunitySignalIntelligence(db, null);
    }

    if (action.stage === 'completed') {
      for (const cid of action.sourceContributionIds) {
        const contrib = db.communityContributions.find(c => c.id === cid);
        if (contrib) contrib.resolved = true;
      }
    }

    if (typeof req.body?.updateNote === 'string' && req.body.updateNote.trim()) {
      action.updates.unshift({
        id: makeId('aupd'),
        authorId: actor.id,
        authorName: actor.name,
        note: req.body.updateNote.trim().slice(0, 500),
        stageAtTime: action.stage,
        createdAt: now,
      });
    }

    action.updatedAt = now;
    recordActorAudit(
      db,
      actor,
      'ACTION_REQUEST_UPDATED',
      'action_request',
      action.id,
      'Coordination Action Engine',
      `${actor.name} updated "${action.title}" to stage ${action.stage}`
    );
    saveDb(db);

    emitRealtimeEvent({ event: 'action:updated', payload: { actionId: action.id, stage: action.stage }, broadcastAll: true });
    return res.json({ action });
  });
}
