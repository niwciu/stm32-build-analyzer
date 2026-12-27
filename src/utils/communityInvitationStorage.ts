import { promises as fs } from 'fs';
import * as path from 'path';

export interface InvitationClaim {
  markSeen(): Promise<void>;
  release(): Promise<void>;
}

export interface InvitationClaimStore {
  acquire(): Promise<InvitationClaim | undefined>;
}

type StorageUri = { scheme: string; fsPath: string; authority: string };

/**
 * Native VS Code's user-data filesystem uses the vscode-userdata scheme for
 * physically local appSettingsHome (see the editor's native environment
 * service). Do not reinterpret a browser/remote/unknown URI as a local path.
 */
export function localInvitationStoragePath(
  uri: StorageUri,
  desktop: boolean,
  remoteName: string | undefined
): string | undefined {
  if (!path.isAbsolute(uri.fsPath)) {
    return undefined;
  }
  if (uri.scheme === 'file') {
    return uri.fsPath;
  }
  if (uri.scheme === 'vscode-userdata' && desktop && !remoteName && !uri.authority) {
    return uri.fsPath;
  }
  return undefined;
}

const CLAIM_FILE = 'community-invitation-2026.claim';
const SEEN_FILE = 'community-invitation-2026.seen';

function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.stat(file);
    return true;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return false;
    }
    throw error;
  }
}

class FileInvitationClaim implements InvitationClaim {
  private pending = true;

  constructor(
    private readonly claimPath: string,
    private readonly seenPath: string
  ) {}

  async markSeen(): Promise<void> {
    if (!this.pending) {
      return;
    }
    // Never unlink the claim if rename fails: failing closed avoids repeated
    // invitations even if another window's globalState cache is out of date.
    this.pending = false;
    await fs.rename(this.claimPath, this.seenPath);
  }

  async release(): Promise<void> {
    if (!this.pending) {
      return;
    }
    this.pending = false;
    try {
      await fs.unlink(this.claimPath);
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) {
        throw error;
      }
    }
  }
}

/**
 * Coordinate local VS Code extension hosts sharing the same file-backed
 * globalStorageUri (the editor/profile's storage location). An exclusive
 * create reserves the invitation; atomic rename commits it after the paint
 * acknowledgement. We deliberately do not expire an abandoned claim: after a
 * crash or filesystem error, skipping an optional invitation is preferable to
 * showing it twice. Normal view disposal before a paint releases the claim.
 */
export class FileCommunityInvitationStore implements InvitationClaimStore {
  constructor(private readonly directory: string) {}

  async acquire(): Promise<InvitationClaim | undefined> {
    await fs.mkdir(this.directory, { recursive: true });
    const claimPath = path.join(this.directory, CLAIM_FILE);
    const seenPath = path.join(this.directory, SEEN_FILE);
    if (await exists(seenPath)) {
      return undefined;
    }

    try {
      const handle = await fs.open(claimPath, 'wx', 0o600);
      await handle.close();
    } catch (error) {
      if (hasCode(error, 'EEXIST')) {
        return undefined;
      }
      throw error;
    }

    const claim = new FileInvitationClaim(claimPath, seenPath);
    try {
      // A different host may have renamed its claim just before our exclusive
      // create. Check the permanent marker again after acquiring the claim.
      if (await exists(seenPath)) {
        await claim.release();
        return undefined;
      }
      return claim;
    } catch (error) {
      await claim.release();
      throw error;
    }
  }
}
