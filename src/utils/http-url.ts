/** Whether `url` is an http(s) link, the only kind the panel opens: a commit
 *  message may hold `javascript:` and other schemes. Shared with the webview. */
export function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}
