import type { Memento } from 'vscode';
import { randomUUID } from 'crypto';
import type { InvitationClaim, InvitationClaimStore } from './communityInvitationStorage';

// One campaign across versions, workspaces and analyzer view modes.
export const COMMUNITY_INVITATION_KEY = 'communityInvitation.universalBuildAnalyzer2026';
export const COMMUNITY_DISCUSSION_URL =
  'https://github.com/niwciu/stm32-build-analyzer/discussions/26';

const RENDER_ACK_GRACE_MS = 500;
type InvitationState = Pick<Memento, 'get' | 'update'>;
const pendingInvitations = new WeakSet<InvitationState>();
const shownInSession = new WeakSet<InvitationState>();

function throwFailures(results: PromiseSettledResult<unknown>[]): void {
  const failures = results.filter(
    (result): result is PromiseRejectedResult => result.status === 'rejected'
  );
  if (failures.length > 0) {
    throw new AggregateError(failures.map(result => result.reason), 'Community invitation action failed');
  }
}

export class CommunityInvitation {
  private active = false;
  private reserved = false;
  private generation = 0;
  private offerId?: string;
  private claim?: InvitationClaim;
  private marking?: Promise<boolean>;
  private releasing?: Promise<void>;
  private closing?: Promise<void>;

  constructor(
    private readonly state: InvitationState,
    private readonly openDiscussion: (url: string) => Thenable<unknown>,
    private readonly claimStore: InvitationClaimStore | undefined
  ) {}

  public async showOnce(showBanner: (offerId: string) => Thenable<boolean>): Promise<boolean> {
    // Skip an optional invitation if its profile cannot be atomically coordinated.
    if (!this.claimStore) {
      return false;
    }
    await this.closing;
    await this.releasing;
    if (
      this.state.get<boolean>(COMMUNITY_INVITATION_KEY)
      || pendingInvitations.has(this.state)
      || shownInSession.has(this.state)
    ) {
      return false;
    }

    pendingInvitations.add(this.state);
    this.reserved = true;
    const generation = ++this.generation;

    try {
      const claim = await this.claimStore.acquire();
      if (!claim) {
        if (generation === this.generation) {
          await this.releaseReservation();
        }
        return false;
      }
      if (!this.reserved || generation !== this.generation) {
        // The panel disappeared before the filesystem operation finished.
        await claim.release();
        return false;
      }
      this.claim = claim;
      this.offerId = randomUUID();
      this.active = true;
      const shown = await showBanner(this.offerId);
      if (!shown && generation === this.generation && !this.marking) {
        // VS Code confirmed that delivery failed; there is no paint to await.
        this.active = false;
        this.generation++;
        await this.releaseReservation();
      }
      return shown;
    } catch (error) {
      if (generation === this.generation) {
        await this.dispose();
      }
      throw error;
    }
  }

  public rendered(offerId: unknown): Promise<boolean> {
    if (typeof offerId !== 'string' || offerId !== this.offerId) {
      return Promise.resolve(false);
    }
    if (this.marking) {
      return this.marking;
    }
    if (!this.reserved || !this.claim) {
      // A stale paint after an unrendered claim was released is not accepted.
      return Promise.resolve(false);
    }
    shownInSession.add(this.state);
    const claim = this.claim;
    this.marking = Promise.allSettled([
      Promise.resolve().then(() => claim.markSeen()),
      Promise.resolve().then(() => this.state.update(COMMUNITY_INVITATION_KEY, true)),
    ]).then(async results => {
      await this.releaseReservation();
      throwFailures(results);
      return true;
    });
    return this.marking;
  }

  public async dismiss(offerId: unknown): Promise<boolean> {
    if (!this.active || offerId !== this.offerId) {
      return false;
    }
    const marking = this.rendered(offerId);
    this.active = false;
    return marking;
  }

  public async join(offerId: unknown): Promise<boolean> {
    // Only an explicit action from a view that received the invitation may open
    // the fixed URL. Storage errors must not swallow a deliberate user action.
    if (!this.active || offerId !== this.offerId) {
      return false;
    }
    const marking = this.rendered(offerId);
    this.active = false;
    const opening = Promise.resolve().then(() => this.openDiscussion(COMMUNITY_DISCUSSION_URL));
    // Both actions are attempted independently; the caller logs any failure.
    const results = await Promise.allSettled([marking, opening]);
    throwFailures(results);
    return results[0].status === 'fulfilled' && results[0].value;
  }

  public async dispose(): Promise<void> {
    this.active = false;
    if (this.marking) {
      // An acknowledged paint is already being recorded.
      return;
    }
    if (!this.offerId || !this.claim) {
      this.generation++;
      await this.releaseReservation();
      return;
    }
    if (!this.closing) {
      // A view can be hidden just as its paint acknowledgement is queued.
      // Keep the exclusive claim during a short grace period for that exact
      // offer ID. No acknowledgement means it was never confirmed visible.
      const offerId = this.offerId;
      this.closing = new Promise<void>(resolve => setTimeout(resolve, RENDER_ACK_GRACE_MS))
        .then(async () => {
          if (this.offerId === offerId && !this.marking) {
            this.generation++;
            await this.releaseReservation();
          }
        })
        .finally(() => { this.closing = undefined; });
    }
    await this.closing;
  }

  private releaseReservation(): Promise<void> {
    if (!this.reserved) {
      return this.releasing ?? Promise.resolve();
    }
    this.reserved = false;
    const claim = this.claim;
    this.claim = undefined;
    this.releasing = Promise.resolve()
      .then(() => claim?.release())
      .finally(() => pendingInvitations.delete(this.state));
    return this.releasing;
  }
}
