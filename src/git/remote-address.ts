// A remote's address as shown to the user. Imported by the webview too, so
// this module must stay free of vscode and Node imports.

/** `url` without the password or token it may carry. Over http the user name
 *  goes too, as a token can stand there alone; that of an ssh address stays. */
export function safeRemoteUrl(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)@/i, (whole, scheme: string, login: string) => {
    if (/^https?$/i.test(scheme)) return `${scheme}://***@`;
    const colon = login.indexOf(':');
    return colon < 0 ? whole : `${scheme}://${login.slice(0, colon)}:***@`;
  });
}

/** The short form beside a remote's name: `github.com/owner/repo`. A local path stays whole. */
export function shortRemoteUrl(url: string): string {
  const scheme = /^(?!file:)[a-z][a-z0-9+.-]*:\/\/(?:[^/]*@)?(.+)$/i.exec(url);
  // Two characters or more before the colon: `C:\repo` is a path.
  const scp = scheme ? null : /^(?:[^/@:]+@)?([^/:]{2,}):(?!\/\/)(.+)$/.exec(url);
  const address = scheme ? scheme[1] : scp ? `${scp[1]}/${scp[2].replace(/^\//, '')}` : null;
  return address === null ? url : address.replace(/\/+$/, '').replace(/\.git$/, '');
}
