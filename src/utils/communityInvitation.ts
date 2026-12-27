import type { Memento } from 'vscode';

// Stable campaign key, deliberately not tied to the extension version.
export const COMMUNITY_INVITATION_KEY = 'communityInvitation.universalBuildAnalyzer2026';
export const COMMUNITY_DISCUSSION_URL =
  'https://github.com/niwciu/stm32-build-analyzer/discussions/26';
export const COMMUNITY_INVITATION_MESSAGE =
  'Help make Build Analyzer work with more toolchains. Share a sample build output '
  + 'and shape the next release. This message will only appear once.';
export const COMMUNITY_INVITATION_ACTION = 'Join the discussion';

type InvitationState = Pick<Memento, 'get' | 'update'>;
const pendingInvitations = new WeakSet<InvitationState>();

export async function showCommunityInvitationOnce(
  state: InvitationState,
  showMessage: (message: string, action: string) => Thenable<string | undefined>,
  openDiscussion: (url: string) => Thenable<unknown>
): Promise<void> {
  if (state.get<boolean>(COMMUNITY_INVITATION_KEY) || pendingInvitations.has(state)) {
    return;
  }

  pendingInvitations.add(state);
  try {
    // Persist before displaying so closing or ignoring the message is sufficient
    // to dismiss it permanently, even if VS Code is closed while it is visible.
    await state.update(COMMUNITY_INVITATION_KEY, true);
    const selection = await showMessage(COMMUNITY_INVITATION_MESSAGE, COMMUNITY_INVITATION_ACTION);
    if (selection === COMMUNITY_INVITATION_ACTION) {
      await openDiscussion(COMMUNITY_DISCUSSION_URL);
    }
  } finally {
    pendingInvitations.delete(state);
  }
}
