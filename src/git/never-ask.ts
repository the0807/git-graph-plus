/** Makes git fail where it would ask for a login: the user pressed nothing
 *  that would explain a prompt. */
export const NEVER_ASK = {
  args: ['-c', 'credential.interactive=never'],
  // Empty, not unset: git then asks no program, whatever core.askPass says.
  env: { GIT_ASKPASS: '', SSH_ASKPASS: '', GCM_INTERACTIVE: 'never' },
};
