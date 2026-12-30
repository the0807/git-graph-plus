<script lang="ts">
  import type { PlacedRequest } from '../../../../src/pipelines/types';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { tooltip } from '../../lib/actions/tooltip';
  import { arrivalFade } from '../../lib/arrival-fade';
  import { requestLook, requestTip } from '../../lib/branch-request';
  import { leaveCopy } from '../../lib/leave-copy';
  import { getVsCodeApi } from '../../lib/vscode-api';

  // The pull request of a branch, at the end of its badge.

  interface Props {
    request: PlacedRequest;
    tabStop?: boolean;
    /** In the graph: whether a click means the row, as to select several. */
    passesToRow?: (e: MouseEvent) => boolean;
  }

  let { request, tabStop = true, passesToRow }: Props = $props();

  const look = $derived(requestLook(request));
  const tip = $derived(requestTip(request));

  function open(e: MouseEvent) {
    if (passesToRow?.(e)) return;
    e.stopPropagation();
    // Once for a double-click.
    if (e.detail <= 1) getVsCodeApi().postMessage({ type: 'openExternalUrl', payload: { url: request.url } });
  }

  function onkeydown(e: KeyboardEvent) {
    // The badge would check its branch out.
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  }
</script>

<button
  class="badge-request {look.shows}"
  in:arrivalFade
  out:leaveCopy
  aria-label={tip}
  tabindex={tabStop ? 0 : -1}
  onclick={open}
  ondblclick={(e) => e.stopPropagation()}
  {onkeydown}
  use:tooltip={tip}
><i class="codicon codicon-{look.icon}" use:fadeOnChange={look.shows}></i></button>

<style>
  .badge-request {
    position: relative;
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    align-self: stretch;
    /* To the badge's edge: all of its end can be pressed. */
    margin-right: -0.7rem;
    padding: 0 0.5rem 0 calc(0.6rem - 1px);
    /* Where the line is, which stays as it is under the mouse. */
    border-left: 1px solid transparent;
    border-radius: 0;
    /* Its own, not the badge's: a click does something else here. */
    --badge-over: transparent;
    background: linear-gradient(var(--badge-over), var(--badge-over)) padding-box;
    transition: --badge-over var(--motion-hover);
  }

  .badge-request:hover { --badge-over: var(--fill-strong); }

  /* Only what a click is on lights up, not the badge around it. */
  :global(body .graph-badge.graph-badge:not(.drag-over):has(.badge-request:hover)) { --badge-over: transparent; }

  .badge-request::before {
    content: '';
    position: absolute;
    left: -1px;
    width: 1px;
    height: 1rem;
    background: var(--badge-border, var(--fill-strong));
  }

  .open { color: var(--status-success); }
  .draft { color: var(--text-secondary); }
  .merged { color: var(--status-purple); }
  .closed { color: var(--status-danger); }
  .conflicts, .changes-requested { color: var(--status-attention); }

  /* The end of the badge as the others have it, their border too: on the
     color the current branch's is filled with, only its ink is sure to show. */
  :global(.badge-head) .badge-request {
    margin: -1px calc(-0.7rem - 1px) -1px 0.7rem;
    padding: 0 0.5rem;
    border: 1px solid var(--fill-strong);
    border-left: none;
    border-top-right-radius: var(--radius-control);
    border-bottom-right-radius: var(--radius-control);
    background:
      linear-gradient(var(--badge-over), var(--badge-over)) padding-box,
      linear-gradient(var(--fill), var(--fill)) padding-box,
      var(--bg-primary);
  }

  :global(.badge-head) .badge-request::before { content: none; }

  /* Its border lies on the badge's, which would be cut off. */
  :global(body .ref-badge.badge-head:has(> .badge-request)) { overflow: visible; }

  .badge-request:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -2px;
  }
</style>
