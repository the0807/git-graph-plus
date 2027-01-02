/** The command the user gave for a server, as this computer's shell takes it.
 *  Windows runs only the first line, so there the lines become one, without the
 *  mark that a shell has for a line that goes on. Elsewhere lines mean what the
 *  user wrote. */
export function commandLine(command: string, platform: NodeJS.Platform): string {
  const trimmed = command.trim();
  return platform === 'win32' ? trimmed.replace(/\s*[\\^`]?\r?\n\s*/g, ' ') : trimmed;
}
