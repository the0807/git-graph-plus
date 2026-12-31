import type { MenuAction, MenuItem } from '../components/common/ContextMenu.svelte';
import { currentRuns } from '../../../src/pipelines/status';
import type { PipelineRun } from '../../../src/pipelines/types';
import { t } from './i18n/index.svelte';
import { MAX_COMMIT_RUNS, REF_ICONS, shownState } from './pipeline-format';
import { pipelineStore } from './stores/pipelines.svelte';
import { getVsCodeApi } from './vscode-api';

function runLabel(run: PipelineRun): string {
  const name = [run.name || `#${run.number}`, run.ref].filter(Boolean).join(' · ');
  return `${name} (${t(`pipelines.state.${shownState(run)}`)})`;
}

/** The entry of a commit's menu for its pipelines: with several, a submenu for
 *  each, that of the one its icon opens first. Empty when none is known. */
export function pipelineMenu(hash: string): MenuAction[] {
  const runs = currentRuns(pipelineStore.runsOf(hash));
  if (runs.length === 0) return [];
  const actions = (run: PipelineRun): MenuItem[] => [
    { label: t('pipelines.openInTab'), action: () => pipelineStore.open(hash, run) },
    { label: t('pipelines.openInBrowser'), action: () => getVsCodeApi().postMessage({ type: 'openExternalUrl', payload: { url: run.url } }) },
  ];
  const children: MenuItem[] = runs.length === 1 ? actions(runs[0]) : [
    ...runs.slice(0, MAX_COMMIT_RUNS).map((run): MenuAction => ({ label: runLabel(run), icon: REF_ICONS[run.refKind], action: () => {}, children: actions(run) })),
    ...(runs.length > MAX_COMMIT_RUNS ? [{ label: t('pipelines.moreRuns', { count: runs.length - MAX_COMMIT_RUNS }), disabled: true, action: () => {} }] : []),
  ];
  return [{ label: t('pipelines.menu'), action: () => {}, children }];
}
