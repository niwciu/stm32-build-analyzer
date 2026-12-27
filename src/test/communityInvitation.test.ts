import * as assert from 'assert';
import type { Memento } from 'vscode';
import {
  COMMUNITY_DISCUSSION_URL,
  COMMUNITY_INVITATION_ACTION,
  COMMUNITY_INVITATION_KEY,
  COMMUNITY_INVITATION_MESSAGE,
  showCommunityInvitationOnce,
} from '../utils/communityInvitation';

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

suite('One-time community invitation', () => {
  test('shows the invitation once, persists before the notification, and opens only on explicit action', async () => {
    const state = createState();
    const opened: string[] = [];
    let shown = 0;
    const show = async (message: string, action: string) => {
      assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), true);
      assert.strictEqual(message, COMMUNITY_INVITATION_MESSAGE);
      assert.match(message, /This message will only appear once\./);
      assert.strictEqual(action, 'Join the discussion');
      shown++;
      return COMMUNITY_INVITATION_ACTION;
    };
    const open = async (url: string) => { opened.push(url); };
    await showCommunityInvitationOnce(state, show, open);
    await showCommunityInvitationOnce(state, show, open);
    assert.strictEqual(shown, 1);
    assert.deepStrictEqual(opened, [COMMUNITY_DISCUSSION_URL]);
    assert.strictEqual(COMMUNITY_DISCUSSION_URL, 'https://github.com/niwciu/stm32-build-analyzer/discussions/26');
  });

  test('dismissing the notification persists across a new extension host', async () => {
    const savedState = new Map<string, unknown>();
    let shown = 0;
    const dismiss = async () => {
      shown++;
      return undefined;
    };
    const open = async () => { assert.fail('Dismissing must not open a browser'); };
    await showCommunityInvitationOnce(createState(savedState), dismiss, open);
    await showCommunityInvitationOnce(createState(savedState), dismiss, open);
    assert.strictEqual(shown, 1);
  });

  test('does not open a browser if the notification remains unanswered', async () => {
    const state = createState();
    let resolveNotification: (selection?: string) => void = () => undefined;
    let shown = 0;
    const show = () => {
      shown++;
      return new Promise<string | undefined>(resolve => { resolveNotification = resolve; });
    };
    const open = async () => { assert.fail('No action must not open a browser'); };
    const pending = showCommunityInvitationOnce(state, show, open);
    await Promise.resolve();
    await showCommunityInvitationOnce(state, show, open);
    assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), true);
    assert.strictEqual(shown, 1);
    resolveNotification();
    await pending;
  });

  test('never shows the invitation when persistence fails', async () => {
    const state = createState();
    state.update = async () => { throw new Error('Storage unavailable'); };
    const show = async () => { assert.fail('Must not show before persisting'); };
    const open = async () => { assert.fail('Must not open a browser'); };
    await assert.rejects(showCommunityInvitationOnce(state, show, open), /Storage unavailable/);
  });

  test('a failed external link does not cause the invitation to reappear', async () => {
    const state = createState();
    let shown = 0;
    const show = async () => {
      shown++;
      return COMMUNITY_INVITATION_ACTION;
    };
    const open = async () => { throw new Error('Browser unavailable'); };
    await assert.rejects(showCommunityInvitationOnce(state, show, open), /Browser unavailable/);
    await showCommunityInvitationOnce(state, show, open);
    assert.strictEqual(shown, 1);
  });
});
