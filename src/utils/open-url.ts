import * as vscode from 'vscode';

/** Opens a web address in the browser, exactly as it is given. As a string,
 *  which VS Code takes as well: a Uri is decoded and encoded again, and an
 *  encoded `#`, `&` or `+` doesn't survive that. */
export async function openWebUrl(url: string): Promise<void> {
  await vscode.env.openExternal(url as unknown as vscode.Uri);
}
