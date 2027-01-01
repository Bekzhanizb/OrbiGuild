import { posix, win32 } from 'node:path';

// A startup failure whose message is safe to print: no SQL, stack or record text.
export class StartupError extends Error {}

export function resolveDataDirectory(
  platform: NodeJS.Platform,
  environment: Record<string, string | undefined>,
  home: string,
): string {
  const { isAbsolute, join } = platform === 'win32' ? win32 : posix;
  const override = environment.ORBIGUILD_DATA_DIR;
  if (override !== undefined) {
    if (!isAbsolute(override)) throw new StartupError('ORBIGUILD_DATA_DIR must be an absolute path.');
    return override;
  }

  // The XDG specification says to ignore a relative value; do the same on Windows.
  const absolute = (value: string | undefined) => (value && isAbsolute(value) ? value : undefined);
  if (platform === 'win32') return join(absolute(environment.LOCALAPPDATA) ?? join(home, 'AppData', 'Local'), 'OrbiGuild');
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'OrbiGuild');
  return join(absolute(environment.XDG_DATA_HOME) ?? join(home, '.local', 'share'), 'orbiguild');
}
