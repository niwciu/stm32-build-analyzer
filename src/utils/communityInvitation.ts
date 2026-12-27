import type { Memento } from 'vscode';

// One campaign across versions, workspaces and analyzer view modes.
export const COMMUNITY_INVITATION_KEY = 'communityInvitation.universalBuildAnalyzer2026';
export const COMMUNITY_DISCUSSION_URL =
  'https://github.com/niwciu/stm32-build-analyzer/discussions/26';

type InvitationState = Pick<Memento, 'get' | 'update'>;
const pendingInvitations = new WeakSet<InvitationState>();
const shownInSession = new WeakSet<InvitationState>();

export class CommunityInvitation {
  private active = false;
  private reserved = false;
  private marking?: Promise<void>;

  constructor(
    private readonly state: InvitationState,
    private readonly openDiscussion: (url: string) => Thenable<unknown>
  ) {}

  public async showOnce(showBanner: () => Thenable<boolean>): Promise<boolean> {
    if (
      this.state.get<boolean>(COMMUNITY_INVITATION_KEY)
      || pendingInvitations.has(this.state)
      || shownInSession.has(this.state)
    ) {
      return false;
    }

    // Reserve while the view renders. A second renderer must not offer again.
    pendingInvitations.add(this.state);
    this.reserved = true;
    this.active = true;
    try {
      const shown = await showBanner();
      if (!shown) {
        this.dispose();
      }
      return shown;
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  public rendered(): Promise<void> {
    // The webview confirms its paint. Record immediately, independent of how
    // the user later closes the analyzer, switches views or closes VS Code.
    if (this.marking) {
      return this.marking;
    }
    if (!this.reserved) {
      return Promise.resolve();
    }
    shownInSession.add(this.state);
    this.marking = Promise.resolve()
      .then(() => this.state.update(COMMUNITY_INVITATION_KEY, true))
      .finally(() => this.releaseReservation());
    return this.marking;
  }

  public async dismiss(): Promise<void> {
    if (!this.active) {
      return;
    }
    // An explicit interaction also proves the banner has been rendered.
    const marking = this.rendered();
    this.active = false;
    await marking;
  }

  public async join(): Promise<void> {
    // Accept only an explicit action from a view that received the invitation.
    // The destination is fixed in the extension; the webview supplies no URL.
    if (!this.active) {
      return;
    }
    const marking = this.rendered();
    this.active = false;
    await marking;
    await this.openDiscussion(COMMUNITY_DISCUSSION_URL);
  }

  public dispose(): void {
    this.active = false;
    // A view destroyed before its paint acknowledgement has not consumed the
    // campaign. Once acknowledged, its pending state write can finish normally.
    if (!this.marking) {
      this.releaseReservation();
    }
  }

  private releaseReservation(): void {
    if (this.reserved) {
      this.reserved = false;
      pendingInvitations.delete(this.state);
    }
  }
}
