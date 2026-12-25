/**
 * Group the available sessions into the sidebar's three sections.
 *
 * Pure: no services, no React, no I/O. Both snapshots are plain data, so the
 * sidebar's whole structure is decided here and can be tested directly.
 *
 * Attribution is UNIQUE — a session appears in exactly one section, so nothing
 * is listed twice and no section is a duplicate view of another:
 *
 *   1. `项目`   — sessions in the folders of a project (deduped across members)
 *   2. `工作区` — every registered workspace, INCLUDING ones a project claims
 *   3. `聊天`   — sessions no workspace attributes at all
 *
 * A workspace contributes session IDs only; titles and timestamps live in the
 * session list store, so the two snapshots are joined here rather than either
 * being mutated.
 *
 * Archived sessions are excluded: the archive is the user's explicit "hide this
 * from the grouping surfaces" gesture, and the shell owns restoring them.
 */

const { projectStartWorkspaceId } = require('./manifest.cjs');

/**
 * Whether a session belongs in a browsing list at all.
 *
 * Mirrors DSH's own rule (`ui-workspace/src/client/tree.ts`, `sessionVisible`)
 * rather than inventing one, because a second opinion here would disagree with
 * the shipped browser about what a session list contains:
 *
 *   - **Subagent children are not sessions in this list.** They are reachable
 *     through their parent's header catalog, so listing them beside real chats
 *     both mislabels them and floods the section that catches leftovers.
 *   - Archived sessions are visible nowhere.
 *   - A blank session is the provisional "New Session" row, so only the current
 *     one shows; the rest are placeholders, not history.
 *   - A session with no durable title never had a conversation, so it is not a
 *     conversation to list either.
 *
 * A subagent is detected by `origin`, exactly as the shipped browser does.
 *
 * This used to ALSO hide any session whose `parentId` differed from itself, on
 * the reasoning that `origin` is optional on the wire and the stragglers that
 * carry a parent without it were delegates from a build that predates the
 * field. That reasoning was wrong, and it was wrong in the most expensive
 * direction: `child-agent.ts` always writes `origin: 'subagent'`, while DSH's
 * own `session.fork` (`api/session-controller/src/commands.ts`) writes
 * `parentSession` and deliberately NOT `origin` — a fork of a conversation is
 * an ordinary conversation, not a delegate of one. So "has a parent, has no
 * origin" describes a FORK, which is a row the user very much wants to see.
 *
 * Measured on this machine's 271 session artifacts: the parent-without-origin
 * population is a fork and an older copy — both ordinary rows. The pre-`origin`
 * delegates the old rule was written for no longer exist in v4 at all
 * (`origin` absent AND `delegationDepth > 0`: zero sessions). The rule
 * therefore had no true positives left and one real cost: it hid the user's own
 * forked conversations, and any migrated copy, from every section — while DSH's
 * own browser went on showing them (`ui-workspace/src/client/tree.ts` hides
 * `origin === 'subagent'` only; `parentId` there merely ORDERS a fork beside
 * its parent, and a fork whose parent is absent is still listed).
 *
 * `parentId` is therefore not read here at all. Keying on `origin` alone is the
 * shipped rule, and matching it is what keeps the two sidebars from disagreeing
 * about which conversations exist.
 *
 * The title test carries a measured justification. `SessionSummary.title` is the
 * DURABLE title, absent until the host projects one, and the host writes it once
 * a conversation starts. Across every stored session on this machine the two
 * signals agree with no exceptions:
 *
 *   title event AND user message : 96
 *   title event, no user message :  0
 *   no title event, user message :  0
 *   neither                      : 20
 *
 * So `title === undefined` is a reliable stand-in for "no conversation ever
 * happened". It has to be a stand-in: the client snapshot carries `title` and
 * `blank` but never the log, so a rule about content can only key on those.
 *
 * Without this, such a session is listed under the BASENAME OF ITS CWD — the
 * display-title fallback (`service.ts` `displayTitleOf`) — so a directory
 * accumulates rows literally named `dsh-project` that look like conversations
 * and are not.
 *
 * `blank` alone is not enough, which is why this exists: these sessions are
 * already `blank: false` in the store. DSH's bit is cleared by running state and
 * host metadata, not only by a prompt, so it does not reliably mean "has
 * history" — and the store's contract says filtering belongs to the consumer
 * (`service.ts`: "Filtering stays with the consumer").
 *
 * A missing title only counts as a shell once its projections have ARRIVED.
 * `title` comes from the per-session projection store, loaded asynchronously
 * (`manager.ts` `refreshProjections`), so before that lands EVERY session is
 * untitled — and treating that as a shell would blank the entire sidebar on
 * load. `projectionsBySession[id].state` distinguishes the two: 'ready' means
 * the absence is real, anything else means unknown, and unknown is shown.
 */
function sessionVisible(summary, current, archived, projectionReady) {
  // `origin` alone, matching the shipped browser. NOT `parentId`: DSH's own fork
  // writes a parent and no origin, so that test hides ordinary forks — see the
  // measured note above. `parentId` is still read by `deriveSections` for
  // ordering, where it belongs.
  const delegated = summary.origin === 'subagent';
  // Kept even while untitled:
  //   - the CURRENT session, because that row is the provisional New Session and
  //     the user is looking at it;
  //   - a RUNNING one, because a conversation that just started has no durable
  //     title until its first turn completes, and hiding a session mid-turn
  //     would make an active conversation vanish from the list.
  // Only an untitled session that is neither, AND whose projections have loaded,
  // is a shell.
  const shell = projectionReady === true
    && (summary.title === undefined || summary.title === '')
    && summary.id !== current
    && summary.running !== true;
  return !delegated
    && !archived.has(summary.id)
    && !shell
    && (!summary.blank || summary.id === current);
}

/**
 * The selected Session, derived the way the shipped browser derives it.
 *
 * `SessionListState` has no `current` field — not in 0.1.6-alpha.2 and not in
 * 0.1.7-rc.1 — so reading `sessionState.current` silently yielded `undefined`
 * and every blank Session (including the provisional New Session row) was
 * filtered out by {@link sessionVisible}. An earlier version of this function
 * still honoured a caller-supplied `sessionState.current`, which is what let
 * the test for that rule keep passing by writing the very field production
 * never sets; the rule now has a single source, so it cannot be faked into
 * agreement.
 *
 * `retainedBy.mainView` is the rule `ui-workspace/src/client/tree.ts`
 * (`mainSessionId`) actually uses. This is the UNGUARDED value, deliberately:
 * the host feeds it to `sessionVisible` (`tree.ts:340`) and to
 * `pinCurrentBlank` (`WorkspaceBrowser.tsx:911-915`), and neither applies the
 * panel guard. A selected main panel suppresses the HIGHLIGHT only — see
 * {@link deriveSections}, which keeps the two questions apart.
 *
 * @param sessionState - `SessionListState`: `{ ids, byId }`, where each entry is
 *   `{ id, displayTitle, running, blank, origin, updatedAt, retainedBy }`.
 * @returns the current Session id, or `undefined` when none is.
 */
function currentSessionId(sessionState) {
  const byId = (sessionState && sessionState.byId) || {};
  for (const key in byId) {
    if (!Object.prototype.hasOwnProperty.call(byId, key)) continue;
    const session = byId[key];
    if (session !== undefined && session !== null
      && session.retainedBy !== undefined && session.retainedBy !== null
      && session.retainedBy.mainView > 0) {
      return session.id;
    }
  }
  return undefined;
}

/**
 * @param input.projects - the Loom manifest's projects.
 * @param input.snapshot - `WorkspaceSnapshot`: `{ items, archivedSessionIds }`,
 *   where each item is `{ workspaceId, path, title, sessionIds }`.
 * @param input.sessionState - `SessionListState`: `{ ids, byId, projectionsBySession }`,
 *   where each `byId` entry is
 *   `{ id, title, displayTitle, cwd, parentId, running, blank, origin, updatedAt, retainedBy }`.
 * @param input.panelActive - whether a main panel is selected. Plain data, so
 *   this module stays host-free.
 * @returns `{ projectRows, workspaceRows, chatSessions, current, highlighted }`.
 *
 * TWO different questions, and conflating them is a real defect:
 *
 *   - `current` — which Session IS the current one. Decides VISIBILITY: only the
 *     current blank Session is the provisional New Session row; the rest are
 *     placeholders (`sessionVisible`). The host never applies the panel guard
 *     here, so neither do we.
 *   - `highlighted` — which row to DRAW AS SELECTED. The host DOES apply the
 *     guard here (`WorkspaceBrowser.tsx:294-296`: `panelActive ? undefined : …`),
 *     because with a panel open the centre column is not a Conversation.
 *
 * Routing the guarded value into visibility — an earlier version of this did —
 * deletes the New Session row the moment a panel opens, and that row is one the
 * host deliberately keeps.
 */
function deriveSections({ projects, snapshot, sessionState, sessionBindings, panelActive = false, hiddenWorkspaceIds } = {}) {
  const byId = (sessionState && sessionState.byId) || {};
  const archived = new Set((snapshot && snapshot.archivedSessionIds) || []);
  const projections = (sessionState && sessionState.projectionsBySession) || {};
  /**
   * Whether a session's projections have actually ARRIVED.
   *
   * `title` lives in the projection store and is loaded asynchronously, so
   * "no title" means one of two opposite things: a shell, or a session whose
   * projections are still in flight. Only 'ready' settles it. Anything else —
   * including a missing entry — is treated as NOT ready, so the row is shown:
   * a shell that lingers a moment is a far smaller failure than a sidebar that
   * blanks itself while loading.
   */
  const projectionReady = id => (projections[id] || {}).state === 'ready';
  const current = currentSessionId(sessionState);
  const highlighted = panelActive === true ? undefined : current;
  const workspaces = (snapshot && snapshot.items) || [];
  const hiddenWs = hiddenWorkspaceIds instanceof Set
    ? hiddenWorkspaceIds
    : new Set(hiddenWorkspaceIds || []);
  const workspaceById = new Map(workspaces.map(workspace => [workspace.workspaceId, workspace]));

  // Which projects claim each folder, by title. A folder may appear under any
  // number of projects; this is the many-to-many relation the data model
  // supports, read here for display only.
  const claimsByWorkspaceId = new Map();
  for (const project of projects || []) {
    const label = project.title || project.id;
    for (const member of project.members || []) {
      const claims = claimsByWorkspaceId.get(member.workspaceId) || [];
      claims.push(label);
      claimsByWorkspaceId.set(member.workspaceId, claims);
    }
  }

  const bindings = (sessionBindings && typeof sessionBindings === 'object') ? sessionBindings : {};
  const projectIds = new Set((projects || []).map(project => project.id));
  const pinned = new Set((snapshot && snapshot.pinnedSessionIds) || []);

  const isSummaryVisible = summary => (
    sessionVisible(summary, current, archived, projectionReady(summary.id))
  );

  /**
   * Resolve ids to visible summaries, newest first (provisional blank at top,
   * then pinned sessions, then remaining sessions by `updatedAt` desc).
   *
   * Deduped because two members of one project may legitimately list the same
   * session, and a project must show it once. Optional `excludeSet` skips
   * already-attributed ids before sorting.
   */
  const collect = (ids, excludeSet) => {
    const seen = new Set();
    const visible = [];
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      if (seen.has(id) || (excludeSet !== undefined && excludeSet.has(id))) continue;
      seen.add(id);
      const summary = byId[id];
      if (summary === undefined || !isSummaryVisible(summary)) continue;
      visible.push(summary);
    }
    if (visible.length > 1) {
      visible.sort((left, right) => {
        const leftPinned = pinned.has(left.id) ? 1 : 0;
        const rightPinned = pinned.has(right.id) ? 1 : 0;
        if (leftPinned !== rightPinned) return rightPinned - leftPinned;
        return (right.updatedAt || 0) - (left.updatedAt || 0);
      });
      // The provisional New Session row sits at the top of its group, mirroring
      // `pinCurrentBlank` in the shipped browser: it is where the next message
      // goes, not where the newest history is.
      let blankAt = -1;
      for (let i = 0; i < visible.length; i += 1) {
        if (visible[i].blank === true) {
          blankAt = i;
          break;
        }
      }
      if (blankAt > 0) {
        const blankRow = visible[blankAt];
        for (let i = blankAt; i > 0; i -= 1) visible[i] = visible[i - 1];
        visible[0] = blankRow;
      }
    }
    return visible;
  };

  /**
   * Sessions that LIVE in a workspace directory, whether or not it registered them.
   * Pre-filtered to visible summaries so downstream grouping skips hidden rows.
   */
  const sessionIdsList = (sessionState && sessionState.ids) || [];
  const idsByCwd = new Map();
  for (let i = 0; i < sessionIdsList.length; i += 1) {
    const id = sessionIdsList[i];
    const summary = byId[id];
    if (summary === undefined || typeof summary.cwd !== 'string' || summary.cwd === '') continue;
    if (!isSummaryVisible(summary)) continue;
    const list = idsByCwd.get(summary.cwd);
    if (list !== undefined) list.push(id);
    else idsByCwd.set(summary.cwd, [id]);
  }

  /** Append a workspace's registrations and visible residents into `target`. */
  const pushWorkspaceSessionIds = (workspace, target, filterFn) => {
    const registered = workspace.sessionIds;
    if (registered !== undefined) {
      for (let i = 0; i < registered.length; i += 1) {
        const id = registered[i];
        if (filterFn(id)) target.push(id);
      }
    }
    const residents = idsByCwd.get(workspace.path);
    if (residents !== undefined) {
      for (let i = 0; i < residents.length; i += 1) {
        const id = residents[i];
        if (filterFn(id)) target.push(id);
      }
    }
  };

  /**
   * Effective binding for a session:
   *   - `null`: explicitly standalone (never claimed by any project)
   *   - `<projectId>`: exclusively belongs to that project (when it still exists)
   *   - `undefined`: unbound / legacy (falls back to cwd membership)
   */
  const effectiveBindingOf = id => {
    const entry = bindings[id];
    if (entry === undefined || entry === null || typeof entry !== 'object') return undefined;
    if (entry.projectId === null) return null;
    if (typeof entry.projectId === 'string' && projectIds.has(entry.projectId)) return entry.projectId;
    return undefined;
  };

  // Pre-collect sessions explicitly bound to each project (even if their cwd
  // is shared with another project or temporarily outside member workspaces).
  const boundIdsByProject = new Map();
  for (const id of Object.keys(bindings)) {
    const target = effectiveBindingOf(id);
    if (typeof target === 'string') {
      const list = boundIdsByProject.get(target);
      if (list !== undefined) list.push(id);
      else boundIdsByProject.set(target, [id]);
    }
  }

  const projectRows = (projects || []).map(project => {
    const combinedIds = [];
    const explicitIds = boundIdsByProject.get(project.id);
    if (explicitIds !== undefined) {
      for (let i = 0; i < explicitIds.length; i += 1) combinedIds.push(explicitIds[i]);
    }
    const members = project.members || [];
    const allowMemberId = id => {
      const bound = effectiveBindingOf(id);
      // Bound to another project or explicitly standalone -> exclude here.
      return bound === undefined || bound === project.id;
    };
    for (let i = 0; i < members.length; i += 1) {
      const workspace = workspaceById.get(members[i].workspaceId);
      if (workspace !== undefined) pushWorkspaceSessionIds(workspace, combinedIds, allowMemberId);
    }
    return {
      key: project.id,
      project,
      title: project.title,
      folders: members.length,
      // Where the row's New chat starts. A declared starting folder only picks a
      // starting point; membership never privileges one folder during discovery.
      startWorkspaceId: projectStartWorkspaceId(project),
      sessions: collect(combinedIds),
    };
  });

  // EVERY registered workspace is listed. A claimed folder normally defers its
  // sessions to its claiming project(s), EXCEPT sessions explicitly bound as
  // standalone (`projectId: null`), which remain visible right under their
  // workspace row.
  const workspaceRows = [];
  for (let i = 0; i < workspaces.length; i += 1) {
    const workspace = workspaces[i];
    if (hiddenWs.has(workspace.workspaceId)) continue;
    const claimedBy = claimsByWorkspaceId.get(workspace.workspaceId) || [];
    const ids = [];
    if (claimedBy.length > 0) {
      pushWorkspaceSessionIds(workspace, ids, id => effectiveBindingOf(id) === null);
    } else {
      pushWorkspaceSessionIds(workspace, ids, id => {
        const bound = effectiveBindingOf(id);
        return bound === undefined || bound === null;
      });
    }
    workspaceRows.push({
      key: workspace.workspaceId,
      title: workspace.title || workspace.path,
      startWorkspaceId: workspace.workspaceId,
      claimedBy,
      sessions: collect(ids),
    });
  }

  // Whatever no grouping claimed — exclude attributed ids before sorting.
  const attributed = new Set();
  for (let i = 0; i < projectRows.length; i += 1) {
    const sessions = projectRows[i].sessions;
    for (let j = 0; j < sessions.length; j += 1) attributed.add(sessions[j].id);
  }
  for (let i = 0; i < workspaceRows.length; i += 1) {
    const sessions = workspaceRows[i].sessions;
    for (let j = 0; j < sessions.length; j += 1) attributed.add(sessions[j].id);
  }

  const chatSessions = collect(sessionIdsList, attributed);

  return { projectRows, workspaceRows, chatSessions, current, highlighted };
}

/**
 * Flatten all visible sessions across projects, workspaces, and chats into a
 * single cross-project "Recent" list, newest first, annotated with provenance
 * (`projectId`, `projectTitle`, `workspaceTitle`, `pinned`).
 */
function deriveRecentSessions({ projectRows = [], workspaceRows = [], chatSessions = [], snapshot } = {}) {
  const pinned = new Set((snapshot && snapshot.pinnedSessionIds) || []);
  const workspaces = (snapshot && snapshot.items) || [];
  const workspaceTitleByPath = new Map();
  for (const ws of workspaces) {
    if (typeof ws?.path === 'string' && ws.path.length > 0) {
      workspaceTitleByPath.set(ws.path, ws.title || ws.path);
    }
  }

  const bySessionId = new Map();
  const upsert = (summary, meta) => {
    if (!summary || typeof summary.id !== 'string' || bySessionId.has(summary.id)) return;
    const workspaceTitle = meta.workspaceTitle
      || (typeof summary.cwd === 'string' ? workspaceTitleByPath.get(summary.cwd) : undefined);
    bySessionId.set(summary.id, {
      ...summary,
      pinned: pinned.has(summary.id),
      projectId: meta.projectId,
      projectTitle: meta.projectTitle,
      workspaceTitle,
    });
  };

  for (const row of projectRows) {
    for (const summary of row.sessions || []) {
      upsert(summary, { projectId: row.key, projectTitle: row.title });
    }
  }
  for (const row of workspaceRows) {
    for (const summary of row.sessions || []) {
      upsert(summary, { workspaceTitle: row.title });
    }
  }
  for (const summary of chatSessions) {
    upsert(summary, {});
  }

  return [...bySessionId.values()].sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Partition one group's sessions into zero-maintenance time-phase buckets:
 *   - `pinnedAndBlank`: provisional blank row + pinned sessions (always visible)
 *   - `recent`:         <= 7 days (default open)
 *   - `month`:          8..30 days (default collapsed)
 *   - `older`:          > 30 days (default collapsed)
 *
 * When total non-pinned sessions <= `flatThreshold` (5), `useBuckets` is false
 * so small groups render cleanly without extra bucket chrome.
 */
function partitionSessionBuckets(sessions = [], options = {}) {
  const pinned = options.pinnedIds instanceof Set
    ? options.pinnedIds
    : new Set(options.pinnedIds || []);
  const now = typeof options.now === 'number' ? options.now : Date.now();
  const recentCutoff = now - (options.recentDays ?? 7) * DAY_MS;
  const monthCutoff = now - (options.monthDays ?? 30) * DAY_MS;
  const flatThreshold = options.flatThreshold ?? 5;

  const pinnedAndBlank = [];
  const rest = [];
  for (const summary of sessions) {
    if (summary.blank === true || pinned.has(summary.id)) {
      pinnedAndBlank.push(summary);
    } else {
      rest.push(summary);
    }
  }

  if (rest.length <= flatThreshold) {
    return {
      useBuckets: false,
      pinnedAndBlank,
      recent: rest,
      month: [],
      older: [],
    };
  }

  const recent = [];
  const month = [];
  const older = [];
  for (const summary of rest) {
    const ts = typeof summary.updatedAt === 'number' ? summary.updatedAt : now;
    if (ts >= recentCutoff) recent.push(summary);
    else if (ts >= monthCutoff) month.push(summary);
    else older.push(summary);
  }

  return {
    useBuckets: true,
    pinnedAndBlank,
    recent,
    month,
    older,
  };
}

function parseIsoMs(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : -1;
  if (typeof value !== 'string' || value.trim().length === 0) return -1;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : -1;
}

function latestSessionUpdatedAt(row) {
  let latest = -1;
  for (const session of (row && row.sessions) || []) {
    if (typeof session?.updatedAt === 'number' && Number.isFinite(session.updatedAt) && session.updatedAt > latest) {
      latest = session.updatedAt;
    }
  }
  return latest;
}

/**
 * Partition the "项目" tab into the mixed main list and the collapsed
 * inactive standalone folder tray, applying keep-alive rules and search
 * penetration across inactive folders.
 */
function partitionProjectTabEntries({
  projectRows = [],
  workspaceRows = [],
  pinnedIds,
  currentSessionId: currentId,
  query = '',
  now = Date.now(),
  activeDays = 7,
} = {}) {
  const pinnedSet = pinnedIds instanceof Set ? pinnedIds : new Set(pinnedIds || []);
  const activeCutoff = now - activeDays * DAY_MS;
  const needle = String(query ?? '').trim().toLowerCase();

  const isSessionActive = session => (
    (typeof session?.updatedAt === 'number' && Number.isFinite(session.updatedAt) && session.updatedAt >= activeCutoff)
    || pinnedSet.has(session?.id)
    || session?.running === true
    || session?.blank === true
    || (currentId !== undefined && session?.id === currentId)
  );

  const projectEntries = (projectRows || []).map((row, index) => ({
    kind: 'project',
    row,
    standaloneTag: false,
    sortTime: Math.max(
      latestSessionUpdatedAt(row),
      parseIsoMs(row?.project?.updatedAt),
      parseIsoMs(row?.project?.createdAt),
    ),
    _active: true,
    _index: index,
  }));

  const standaloneEntries = [];
  for (let index = 0; index < (workspaceRows || []).length; index += 1) {
    const row = workspaceRows[index];
    const sessions = row?.sessions || [];
    const claimed = Array.isArray(row?.claimedBy) && row.claimedBy.length > 0;
    if (claimed && sessions.length === 0) continue;

    const active = sessions.some(isSessionActive);
    const latest = latestSessionUpdatedAt(row);
    const sortTime = latest >= 0 ? latest : (active ? now : -1);
    standaloneEntries.push({
      kind: 'workspace',
      row,
      standaloneTag: claimed,
      sortTime,
      _active: active,
      _index: index,
    });
  }

  const compareMain = (left, right) => {
    if (right.sortTime !== left.sortTime) return right.sortTime - left.sortTime;
    if (left.kind !== right.kind) return left.kind === 'project' ? -1 : 1;
    return left._index - right._index;
  };
  const compareInactive = (left, right) => {
    if (right.sortTime !== left.sortTime) return right.sortTime - left.sortTime;
    return left._index - right._index;
  };
  const stripMeta = ({ kind, row, standaloneTag, sortTime }) => ({ kind, row, standaloneTag, sortTime });

  if (needle === '') {
    const activeStandalone = standaloneEntries.filter(entry => entry._active);
    const inactiveStandalone = standaloneEntries.filter(entry => !entry._active);
    const mainItems = [...projectEntries, ...activeStandalone].sort(compareMain).map(stripMeta);
    const inactiveWorkspaces = inactiveStandalone.sort(compareInactive).map(stripMeta);
    return {
      mainItems,
      inactiveWorkspaces,
      visibleCount: mainItems.length,
      totalMatchCount: mainItems.length + inactiveWorkspaces.length,
    };
  }

  const matched = [];
  for (const entry of [...projectEntries, ...standaloneEntries]) {
    const titleMatches = String(entry.row?.title ?? '').toLowerCase().includes(needle);
    const filteredSessions = (entry.row?.sessions || []).filter(
      session => String(session?.displayTitle ?? '').toLowerCase().includes(needle),
    );
    if (!titleMatches && filteredSessions.length === 0) continue;
    matched.push({
      ...entry,
      row: { ...entry.row, sessions: filteredSessions },
    });
  }

  const mainItems = matched.sort(compareMain).map(stripMeta);
  return {
    mainItems,
    inactiveWorkspaces: [],
    visibleCount: mainItems.length,
    totalMatchCount: mainItems.length,
  };
}

function countVisibleSessions({ projectRows = [], workspaceRows = [], chatSessions = [] } = {}) {
  const seen = new Set();
  for (let i = 0; i < projectRows.length; i += 1) {
    const sessions = projectRows[i].sessions || [];
    for (let j = 0; j < sessions.length; j += 1) seen.add(sessions[j].id);
  }
  for (let i = 0; i < workspaceRows.length; i += 1) {
    const sessions = workspaceRows[i].sessions || [];
    for (let j = 0; j < sessions.length; j += 1) seen.add(sessions[j].id);
  }
  for (let i = 0; i < chatSessions.length; i += 1) {
    seen.add(chatSessions[i].id);
  }
  return seen.size;
}

function countProjectTabEntries({
  projectRows = [],
  workspaceRows = [],
  pinnedIds,
  currentSessionId: currentId,
  now = Date.now(),
  activeDays = 7,
} = {}) {
  const pinnedSet = pinnedIds instanceof Set ? pinnedIds : new Set(pinnedIds || []);
  const activeCutoff = now - activeDays * DAY_MS;
  let count = projectRows.length;
  for (let i = 0; i < workspaceRows.length; i += 1) {
    const row = workspaceRows[i];
    const sessions = row?.sessions || [];
    const claimed = Array.isArray(row?.claimedBy) && row.claimedBy.length > 0;
    if (claimed && sessions.length === 0) continue;
    let active = false;
    for (let j = 0; j < sessions.length; j += 1) {
      const session = sessions[j];
      if ((typeof session?.updatedAt === 'number' && Number.isFinite(session.updatedAt) && session.updatedAt >= activeCutoff)
        || pinnedSet.has(session?.id)
        || session?.running === true
        || session?.blank === true
        || (currentId !== undefined && session?.id === currentId)) {
        active = true;
        break;
      }
    }
    if (active) count += 1;
  }
  return count;
}

module.exports = {
  countProjectTabEntries,
  countVisibleSessions,
  currentSessionId,
  deriveRecentSessions,
  deriveSections,
  partitionProjectTabEntries,
  partitionSessionBuckets,
  sessionVisible,
};
