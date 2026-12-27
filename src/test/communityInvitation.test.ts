import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Memento } from 'vscode';
import {
  CommunityInvitation,
  COMMUNITY_DISCUSSION_URL,
  COMMUNITY_INVITATION_KEY,
} from '../utils/communityInvitation';
import {
  FileCommunityInvitationStore,
  InvitationClaim,
  InvitationClaimStore,
  localInvitationStoragePath,
} from '../utils/communityInvitationStorage';

type InvitationState = Pick<Memento, 'get' | 'update'>;

function createState(backing = new Map<string, unknown>()): InvitationState {
  return {
    get: <T>(key: string, defaultValue?: T): T | undefined =>
      backing.has(key) ? backing.get(key) as T : defaultValue,
    update: async (key: string, value: unknown): Promise<void> => {
      backing.set(key, value);
    },
  } as InvitationState;
}

function createMemoryStore(): InvitationClaimStore {
  let reserved = false;
  let seen = false;
  return {
    acquire: async () => {
      if (reserved || seen) {return undefined;}
      reserved = true;
      return {
        markSeen: async () => { seen = true; reserved = false; },
        release: async () => { reserved = false; },
      };
    },
  };
}

async function offer(invitation: CommunityInvitation): Promise<string> {
  let offerId: string | undefined;
  assert.strictEqual(await invitation.showOnce(async id => {
    offerId = id;
    return true;
  }), true);
  assert.ok(offerId);
  return offerId;
}

async function withStore(test: (dir: string) => Promise<void>): Promise<void> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'community-invitation-'));
  try {
    await test(dir);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

function failureContains(error: unknown, message: string): boolean {
  return error instanceof AggregateError
    ? error.errors.some(reason => failureContains(reason, message))
    : error instanceof Error && error.message.includes(message);
}

const noOpen = async () => { assert.fail('This action must not open a browser'); };

suite('One-time community banner', () => {
  test('records confirmed render, and opens the fixed discussion only for an explicit valid offer', async () => {
    const state = createState();
    const opened: string[] = [];
    const invitation = new CommunityInvitation(state, async url => { opened.push(url); }, createMemoryStore());
    assert.strictEqual(await invitation.join('unissued'), false);
    const id = await offer(invitation);
    assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), undefined);
    assert.strictEqual(await invitation.showOnce(async () => true), false);
    assert.strictEqual(await invitation.rendered('wrong-id'), false);
    assert.strictEqual(await invitation.rendered(id), true);
    assert.strictEqual(await invitation.rendered(id), true);
    assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), true);
    assert.strictEqual(await invitation.showOnce(async () => true), false);
    assert.deepStrictEqual(opened, []);
    assert.strictEqual(await invitation.join('wrong-id'), false);
    assert.strictEqual(await invitation.join(id), true);
    assert.strictEqual(await invitation.join(id), false);
    assert.deepStrictEqual(opened, [COMMUNITY_DISCUSSION_URL]);
    assert.strictEqual(COMMUNITY_DISCUSSION_URL, 'https://github.com/niwciu/stm32-build-analyzer/discussions/26');
  });

  test('ordinary panel closure after render is permanent across another view or host restart', async () => {
    const savedState = new Map<string, unknown>();
    const store = createMemoryStore();
    const original = new CommunityInvitation(createState(savedState), noOpen, store);
    const id = await offer(original);
    assert.strictEqual(await original.rendered(id), true);
    await original.dispose();
    const reloaded = new CommunityInvitation(createState(savedState), noOpen, store);
    assert.strictEqual(await reloaded.showOnce(async () => true), false);
    assert.strictEqual(await reloaded.join(id), false);
  });

  test('explicit dismissal records the campaign even if paint acknowledgement is delayed', async () => {
    const savedState = new Map<string, unknown>();
    const store = createMemoryStore();
    const original = new CommunityInvitation(createState(savedState), noOpen, store);
    const id = await offer(original);
    assert.strictEqual(await original.dismiss(id), true);
    await original.join(id);
    assert.strictEqual(savedState.get(COMMUNITY_INVITATION_KEY), true);
    const reloaded = new CommunityInvitation(createState(savedState), noOpen, store);
    assert.strictEqual(await reloaded.showOnce(async () => true), false);
  });

  test('independent hosts sharing the same file-backed storage atomically reserve only one invitation', async () => {
    await withStore(async dir => {
      const firstState = createState();
      const secondState = createState();
      const first = new CommunityInvitation(firstState, noOpen, new FileCommunityInvitationStore(dir));
      const second = new CommunityInvitation(secondState, noOpen, new FileCommunityInvitationStore(dir));
      let firstId = '';
      let secondId = '';
      const offered = await Promise.all([
        first.showOnce(async id => { firstId = id; return true; }),
        second.showOnce(async id => { secondId = id; return true; }),
      ]);
      assert.strictEqual(offered.filter(Boolean).length, 1);
      const winner = offered[0] ? first : second;
      assert.strictEqual(await winner.rendered(offered[0] ? firstId : secondId), true);
      // A stale or entirely independent globalState cache still sees the file marker.
      const third = new CommunityInvitation(createState(), noOpen, new FileCommunityInvitationStore(dir));
      assert.strictEqual(await third.showOnce(async () => true), false);
      assert.strictEqual(await third.join(firstId || secondId), false);
      await withStore(async otherDir => {
        const otherProfile = new CommunityInvitation(createState(), noOpen, new FileCommunityInvitationStore(otherDir));
        const otherId = await offer(otherProfile);
        assert.strictEqual(await otherProfile.rendered(otherId), true);
      });
    });
  });

  test('a quick close retains the exact claim for a queued paint acknowledgement', async () => {
    await withStore(async dir => {
      const state = createState();
      const original = new CommunityInvitation(state, noOpen, new FileCommunityInvitationStore(dir));
      const id = await offer(original);
      const closing = original.dispose();
      const another = new CommunityInvitation(createState(), noOpen, new FileCommunityInvitationStore(dir));
      assert.strictEqual(await another.showOnce(async () => true), false);
      assert.strictEqual(await original.rendered(id), true);
      await closing;
      assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), true);
      const restarted = new CommunityInvitation(createState(), noOpen, new FileCommunityInvitationStore(dir));
      assert.strictEqual(await restarted.showOnce(async () => true), false);
    });
  });

  test('closing without paint releases the claim, and a stale ACK cannot consume a new offer', async () => {
    await withStore(async dir => {
      const state = createState();
      const original = new CommunityInvitation(state, noOpen, new FileCommunityInvitationStore(dir));
      const staleId = await offer(original);
      await original.dispose();
      assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), undefined);
      const newId = await offer(original);
      assert.notStrictEqual(newId, staleId);
      assert.strictEqual(await original.rendered(staleId), false);
      assert.strictEqual(await original.join(staleId), false);
      assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), undefined);
      assert.strictEqual(await original.rendered(newId), true);
      assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), true);
    });
  });

  test('a failed post releases the unrendered reservation without consuming it', async () => {
    const state = createState();
    const store = createMemoryStore();
    const invitation = new CommunityInvitation(state, noOpen, store);
    assert.strictEqual(await invitation.showOnce(async () => false), false);
    assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), undefined);
    const reopened = new CommunityInvitation(state, noOpen, store);
    assert.strictEqual(await reopened.rendered(await offer(reopened)), true);
  });

  test('a close during asynchronous reservation releases the acquired filesystem claim', async () => {
    let releaseClaim!: (claim: InvitationClaim) => void;
    let released = 0;
    let enteringAcquire!: () => void;
    const acquired = new Promise<void>(resolve => { enteringAcquire = resolve; });
    const store: InvitationClaimStore = {
      acquire: () => {
        enteringAcquire();
        return new Promise<InvitationClaim>(resolve => { releaseClaim = resolve; });
      },
    };
    const invitation = new CommunityInvitation(createState(), noOpen, store);
    const showing = invitation.showOnce(async () => {
      assert.fail('A disposed renderer must not receive the invitation');
    });
    await acquired;
    await invitation.dispose();
    releaseClaim({
      markSeen: async () => { assert.fail('No render was confirmed'); },
      release: async () => { released++; },
    });
    assert.strictEqual(await showing, false);
    assert.strictEqual(released, 1);
  });

  test('persists exactly once during concurrent paint and dismiss acknowledgements', async () => {
    const state = createState();
    const update = state.update.bind(state);
    let writes = 0;
    state.update = async (key, value) => { writes++; await update(key, value); };
    const invitation = new CommunityInvitation(state, noOpen, createMemoryStore());
    const id = await offer(invitation);
    assert.deepStrictEqual(await Promise.all([
      invitation.rendered(id), invitation.rendered(id), invitation.dismiss(id)
    ]), [true, true, true]);
    assert.strictEqual(writes, 1);
  });

  test('storage failure does not swallow an explicit Join click or allow another window to display', async () => {
    await withStore(async dir => {
      const state = createState();
      state.update = async () => { throw new Error('Storage unavailable'); };
      const opened: string[] = [];
      const invitation = new CommunityInvitation(state, async url => { opened.push(url); }, new FileCommunityInvitationStore(dir));
      const id = await offer(invitation);
      await assert.rejects(invitation.join(id), error => failureContains(error, 'Storage unavailable'));
      assert.deepStrictEqual(opened, [COMMUNITY_DISCUSSION_URL]);
      assert.strictEqual(await invitation.join(id), false);
      const another = new CommunityInvitation(createState(), noOpen, new FileCommunityInvitationStore(dir));
      assert.strictEqual(await another.showOnce(async () => true), false);
    });
  });

  test('a failed external link does not cause the invitation to reappear', async () => {
    const state = createState();
    const invitation = new CommunityInvitation(state, async () => {
      throw new Error('Browser unavailable');
    }, createMemoryStore());
    const id = await offer(invitation);
    await invitation.rendered(id);
    await assert.rejects(invitation.join(id), error => failureContains(error, 'Browser unavailable'));
    assert.strictEqual(await invitation.join(id), false);
    assert.strictEqual(await invitation.showOnce(async () => true), false);
  });

  test('native desktop VS Code user-data storage maps to its physical path, but virtual storage does not', () => {
    const fsPath = path.resolve(os.tmpdir(), 'example-profile');
    const uri = { scheme: 'vscode-userdata', fsPath, authority: '' };
    assert.strictEqual(localInvitationStoragePath(uri, true, undefined), fsPath);
    assert.strictEqual(localInvitationStoragePath(uri, false, undefined), undefined);
    assert.strictEqual(localInvitationStoragePath(uri, true, 'ssh-remote'), undefined);
    assert.strictEqual(localInvitationStoragePath({ ...uri, authority: 'other-host' }, true, undefined), undefined);
    assert.strictEqual(localInvitationStoragePath({ ...uri, fsPath: 'relative-path' }, true, undefined), undefined);
    assert.strictEqual(localInvitationStoragePath({ ...uri, scheme: 'file' }, true, undefined), fsPath);
    assert.strictEqual(localInvitationStoragePath({ ...uri, scheme: 'other' }, true, undefined), undefined);
  });

  test('unsupported shared storage and an outstanding claim both fail closed', async () => {
    const unavailable = new CommunityInvitation(createState(), noOpen, undefined);
    assert.strictEqual(await unavailable.showOnce(async () => true), false);
    await withStore(async dir => {
      const abandoned = await new FileCommunityInvitationStore(dir).acquire();
      assert.ok(abandoned);
      const blocked = new CommunityInvitation(createState(), noOpen, new FileCommunityInvitationStore(dir));
      assert.strictEqual(await blocked.showOnce(async () => true), false);
      await abandoned.release();
    });
  });

  test('the shared template has one hidden, accessible theme-aware banner above both analyzer views', () => {
    const template = fs.readFileSync(
      path.resolve(__dirname, '../../resources/build-analyzer.html'),
      'utf8'
    );
    assert.strictEqual(template.match(/id="communityInvitationBanner"/g)?.length, 1);
    assert.match(template, /id="communityInvitationBanner"[^>]+role="region"[^>]+aria-labelledby="communityInvitationTitle"[^>]+hidden/);
    assert.ok(template.indexOf('id="communityInvitationBanner"') < template.indexOf('<div class="toolbar">'));
    assert.match(template, /<button[^>]+id="communityInvitationJoin"[^>]+type="button">Join the discussion<\/button>/);
    assert.match(template, /id="communityInvitationDismiss"[^>]+aria-label="Dismiss invitation"/);
    assert.match(template, /This invitation will only appear once\./);
    assert.match(template, /\.community-banner\[hidden\]\s*\{\s*display:\s*none;/);
    assert.match(template, /\.community-banner\s*\{[^}]*--vscode-editor-background/s);
    assert.match(template, /\.community-action\s*\{[^}]*--vscode-button-background/s);
  });
});
