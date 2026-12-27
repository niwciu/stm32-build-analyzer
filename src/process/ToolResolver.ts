import * as fs from 'fs';
import * as path from 'path';

export type ToolResolutionSource = 'configured-directory' | 'path';

export interface ToolResolution {
  readonly command: string;
  /** Physical executable name when an adapter accepts interchangeable tool families. */
  readonly toolName?: string;
  readonly source: ToolResolutionSource;
  readonly configuredCandidate?: string;
}

export interface ToolResolver {
  resolve(tool: string): ToolResolution;
}

export type ToolPathExists = (candidate: string) => boolean;

export function getToolFilename(
  tool: string,
  platform: NodeJS.Platform = process.platform
): string {
  return tool + (platform === 'win32' ? '.exe' : '');
}

/** Prefers an existing configured binary and otherwise lets PATH resolve it. */
export class ConfiguredDirectoryToolResolver implements ToolResolver {
  constructor(
    private readonly configuredDirectory: string,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly pathExists: ToolPathExists = fs.existsSync
  ) {}

  resolve(tool: string): ToolResolution {
    if (this.configuredDirectory) {
      const configuredCandidate = path.join(
        this.configuredDirectory,
        getToolFilename(tool, this.platform)
      );
      if (this.pathExists(configuredCandidate)) {
        return {
          command: configuredCandidate,
          source: 'configured-directory',
          configuredCandidate,
        };
      }
      return {
        command: tool,
        source: 'path',
        configuredCandidate,
      };
    }

    return { command: tool, source: 'path' };
  }
}

/**
 * LLVM and ST LLVM emit the same object-tool output but use different executable
 * names. Select a family and directory once; never combine objdump and nm from
 * different installations, even when PATH contains several partial toolchains.
 */
export class LlvmToolPairResolver implements ToolResolver {
  private selected?: Readonly<Record<string, ToolResolution>>;

  constructor(
    private readonly configuredDirectory: string,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly searchPath: string = process.env.PATH ?? '',
    private readonly pathExists: ToolPathExists = isExecutableFile
  ) {}

  resolve(tool: string): ToolResolution {
    if (tool !== 'llvm-objdump' && tool !== 'llvm-nm') {
      return new ConfiguredDirectoryToolResolver(
        this.configuredDirectory, this.platform, this.pathExists
      ).resolve(tool);
    }
    this.selected ??= this.selectPair();
    return this.selected[tool];
  }

  private get paths(): typeof path.posix {
    return this.platform === 'win32' ? path.win32 : path.posix;
  }

  private selectPair(): Readonly<Record<string, ToolResolution>> {
    // Configured directory takes precedence over every PATH entry. Skip empty
    // entries so that an empty component cannot implicitly search the workspace.
    const directories = [
      ...(this.configuredDirectory ? [{
        directory: this.paths.resolve(this.configuredDirectory),
        source: 'configured-directory' as const,
      }] : []),
      ...this.searchPath.split(this.paths.delimiter)
        .map(directory => directory.replace(/^"|"$/g, ''))
        .filter(directory => directory && this.paths.isAbsolute(directory))
        .map(directory => ({ directory, source: 'path' as const })),
    ];
    const families = ['llvm', 'starm'] as const;
    const candidates = directories.flatMap(({ directory, source }) =>
      families.map(family => {
        const objdump = `${family}-objdump`;
        const nm = `${family}-nm`;
        const objdumpPath = this.paths.join(directory, getToolFilename(objdump, this.platform));
        const nmPath = this.paths.join(directory, getToolFilename(nm, this.platform));
        return {
          directory, source, objdump, nm, objdumpPath, nmPath,
          hasObjdump: this.pathExists(objdumpPath),
          hasNm: this.pathExists(nmPath),
        };
      })
    );
    // Prefer a complete pair. If no pair exists, keep the optional nm failure
    // behavior, but constrain both commands to the selected objdump directory.
    const selected = candidates.find(candidate => candidate.hasObjdump && candidate.hasNm)
      ?? candidates.find(candidate => candidate.hasObjdump)
      ?? candidates.find(candidate => candidate.hasNm);
    if (!selected) {
      // Neither tool was found. Report a missing executable, without deferring
      // independently to the shell's PATH lookup (which could mix families).
      const directory = directories[0]?.directory ?? this.paths.parse(this.paths.resolve('.')).root;
      const source = directories[0]?.source ?? 'path';
      return this.resolutions(
        'llvm-objdump', 'llvm-nm',
        this.paths.join(directory, getToolFilename('llvm-objdump', this.platform)),
        this.paths.join(directory, getToolFilename('llvm-nm', this.platform)),
        source
      );
    }
    return this.resolutions(
      selected.objdump, selected.nm, selected.objdumpPath, selected.nmPath, selected.source
    );
  }

  private resolutions(
    objdump: string,
    nm: string,
    objdumpPath: string,
    nmPath: string,
    source: ToolResolutionSource
  ): Readonly<Record<string, ToolResolution>> {
    const make = (name: string, command: string): ToolResolution => ({
      command,
      toolName: name,
      source,
      ...(this.configuredDirectory ? {
        configuredCandidate: this.paths.join(
          this.configuredDirectory, getToolFilename(name, this.platform)
        ),
      } : {}),
    });
    return {
      'llvm-objdump': make(objdump, objdumpPath),
      'llvm-nm': make(nm, nmPath),
    };
  }
}

function isExecutableFile(candidate: string): boolean {
  try {
    fs.accessSync(candidate, fs.constants.X_OK);
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}
