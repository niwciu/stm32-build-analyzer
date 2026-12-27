import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import type { Memento } from 'vscode';
import {
  CommunityInvitation,
  COMMUNITY_DISCUSSION_URL,
  COMMUNITY_INVITATION_KEY,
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

suite('One-time community banner', () => {
  test('records confirmed render, and opens the fixed discussion only on an explicit join', async () => {
    const state = createState();
    const opened: string[] = [];
    let shown = 0;
    const invitation = new CommunityInvitation(state, async url => { opened.push(url); });
    await invitation.join();
    assert.deepStrictEqual(opened, []);
    const show = async () => {
      assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), undefined);
      shown++;
      return true;
    };
    assert.strictEqual(await invitation.showOnce(show), true);
    assert.strictEqual(await invitation.showOnce(show), false);
    await invitation.rendered();
    await invitation.rendered();
    assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), true);
    assert.strictEqual(await invitation.showOnce(show), false);
    assert.strictEqual(shown, 1);
    assert.deepStrictEqual(opened, []);
    await invitation.join();
    await invitation.join();
    assert.deepStrictEqual(opened, [COMMUNITY_DISCUSSION_URL]);
    assert.strictEqual(COMMUNITY_DISCUSSION_URL, 'https://github.com/niwciu/stm32-build-analyzer/discussions/26');
  });

  test('ordinary panel closure after render is permanent across another view or host restart', async () => {
    const savedState = new Map<string, unknown>();
    let shown = 0;
    const show = async () => { shown++; return true; };
    const open = async () => { assert.fail('Closing must not open a browser'); };
    const original = new CommunityInvitation(createState(savedState), open);
    await original.showOnce(show);
    await original.rendered();
    original.dispose();
    const reloaded = new CommunityInvitation(createState(savedState), open);
    assert.strictEqual(await reloaded.showOnce(show), false);
    await reloaded.join();
    assert.strictEqual(shown, 1);
  });

  test('explicit dismissal records the campaign even if paint acknowledgement is delayed', async () => {
    const savedState = new Map<string, unknown>();
    const open = async () => { assert.fail('Dismissing must not open a browser'); };
    const original = new CommunityInvitation(createState(savedState), open);
    await original.showOnce(async () => true);
    await original.dismiss();
    await original.join();
    assert.strictEqual(savedState.get(COMMUNITY_INVITATION_KEY), true);
    const reloaded = new CommunityInvitation(createState(savedState), open);
    assert.strictEqual(await reloaded.showOnce(async () => true), false);
  });

  test('a second renderer cannot offer the same reserved campaign', async () => {
    const state = createState();
    let shown = 0;
    const open = async () => { assert.fail('No action must not open a browser'); };
    const first = new CommunityInvitation(state, open);
    const second = new CommunityInvitation(state, open);
    const show = async () => { shown++; return true; };
    assert.strictEqual(await first.showOnce(show), true);
    assert.strictEqual(await second.showOnce(show), false);
    await first.rendered();
    assert.strictEqual(await second.showOnce(show), false);
    assert.strictEqual(shown, 1);
  });

  test('a view closed before paint releases its claim without consuming the invitation', async () => {
    const state = createState();
    const open = async () => { assert.fail('An unrendered view must not open a browser'); };
    const invitation = new CommunityInvitation(state, open);
    assert.strictEqual(await invitation.showOnce(async () => false), false);
    await invitation.join();
    assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), undefined);
    const retry = new CommunityInvitation(state, open);
    assert.strictEqual(await retry.showOnce(async () => true), true);
    retry.dispose();
    assert.strictEqual(state.get<boolean>(COMMUNITY_INVITATION_KEY), undefined);
    const reopened = new CommunityInvitation(state, open);
    assert.strictEqual(await reopened.showOnce(async () => true), true);
    await reopened.rendered();
  });

  test('persists exactly once during concurrent paint and dismiss acknowledgements', async () => {
    const state = createState();
    const update = state.update.bind(state);
    let writes = 0;
    state.update = async (key, value) => { writes++; await update(key, value); };
    const invitation = new CommunityInvitation(state, async () => {
      assert.fail('Dismissing must not open a browser');
    });
    await invitation.showOnce(async () => true);
    await Promise.all([invitation.rendered(), invitation.rendered(), invitation.dismiss()]);
    assert.strictEqual(writes, 1);
  });

  test('failed persistence is reported and does not nag again in the same activation', async () => {
    const state = createState();
    state.update = async () => { throw new Error('Storage unavailable'); };
    const invitation = new CommunityInvitation(state, async () => {
      assert.fail('Must not open a browser after failure');
    });
    await invitation.showOnce(async () => true);
    await assert.rejects(invitation.rendered(), /Storage unavailable/);
    const sameHost = new CommunityInvitation(state, async () => undefined);
    assert.strictEqual(await sameHost.showOnce(async () => true), false);
  });

  test('a failed external link does not cause the invitation to reappear', async () => {
    const state = createState();
    let shown = 0;
    const invitation = new CommunityInvitation(state, async () => {
      throw new Error('Browser unavailable');
    });
    const show = async () => { shown++; return true; };
    await invitation.showOnce(show);
    await invitation.rendered();
    await assert.rejects(invitation.join(), /Browser unavailable/);
    await invitation.join();
    await invitation.showOnce(show);
    assert.strictEqual(shown, 1);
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
