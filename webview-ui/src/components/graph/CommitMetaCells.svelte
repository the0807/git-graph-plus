<script lang="ts">
  import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { tooltip } from '../../lib/actions/tooltip';
  import { arrivalFade } from '../../lib/arrival-fade';
  import { t } from '../../lib/i18n/index.svelte';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { signatureStore } from '../../lib/stores/signatures.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { Commit } from '../../lib/types';
  import { displayName, personTooltip } from '../../lib/utils/github-login';
  import GraphPipelineStatus from '../pipelines/GraphPipelineStatus.svelte';

  // Pipeline status / author / hash / date cells of a row, in the row itself or
  // in the pinned overlay of horizontal-scroll mode. Their widths are
  // CommitGraph's, which its header shares.

  interface Props {
    commit: Commit;
    /** The width of the pipeline status column; 0 while there is none. */
    statusWidth: number;
    /** Whether the row is the graph's tab stop. */
    tabStop: boolean;
  }

  let { commit, statusWidth, tabStop }: Props = $props();
</script>

{#if statusWidth > 0}
  <div class="col-status" role="gridcell" style="width: {statusWidth}px;"><GraphPipelineStatus hash={commit.hash} committedAt={commit.committer.date} {tabStop} /></div>
{/if}
<div class="col-author" role="gridcell">
  {#if commit.hash !== UNCOMMITTED_HASH}
    <span class="author-id" use:tooltip={personTooltip(commit.author.name, commit.author.email)}>
      {#if avatarStore.enabled}
        <img class="avatar-sm" src={avatarStore.url(commit.author.email)} alt="" use:fadeOnChange={avatarStore.has(commit.author.email)} />
      {/if}
      <span class="author-name truncate">{displayName(commit.author.name, commit.author.email)}</span>
    </span>
    {@const sig = uiStore.showSignatureStatus ? signatureStore.status(commit.hash) : undefined}
    {#if sig && sig !== 'none'}
      <i
        class="codicon codicon-{sig === 'good' ? 'pass' : 'question'} sig-icon sig-icon-{sig}"
        in:arrivalFade
        role="img"
        aria-label={sig === 'good' ? t('signature.verified') : t('signature.unverified')}
        use:tooltip={sig === 'good' ? t('signature.verified') : t('signature.unverified')}
      ></i>
    {/if}
  {/if}
</div>
<div class="col-hash" role="gridcell" use:tooltip={commit.hash !== UNCOMMITTED_HASH ? commit.hash : ''}>{commit.hash !== UNCOMMITTED_HASH ? commit.abbreviatedHash : ''}</div>
<div class="col-date" role="gridcell" use:tooltip={commit.hash !== UNCOMMITTED_HASH ? dateFormatStore.tooltip(commit.author.date) : ''}>{commit.hash !== UNCOMMITTED_HASH ? dateFormatStore.short(commit.author.date) : ''}</div>

<style>
  .col-status { flex-shrink: 0; }

  :global(.commit-row.other-branch) .col-author,
  :global(.commit-row.other-branch) .col-hash,
  :global(.commit-row.other-branch) .col-date {
    opacity: 0.6;
  }

  :global(.commit-row.unreachable) .col-author,
  :global(.commit-row.unreachable) .col-hash,
  :global(.commit-row.unreachable) .col-date,
  :global(.meta-row.unreachable) .col-author,
  :global(.meta-row.unreachable) .col-hash,
  :global(.meta-row.unreachable) .col-date {
    opacity: 0.45;
    font-style: italic;
  }

  :global(.meta-row.selected) .col-author,
  :global(.meta-row.selected) .col-hash,
  :global(.meta-row.selected) .col-date { color: var(--text-selected); opacity: 0.8; }

  :global(.meta-row.other-branch) .col-author,
  :global(.meta-row.other-branch) .col-hash,
  :global(.meta-row.other-branch) .col-date { opacity: 0.6; }

  /* Wraps avatar + name so the author-name tooltip is scoped to them only;
     the signature icon sits outside as a sibling so hovering it doesn't also
     trigger this tooltip (which would overlap two tooltips). min-width:0 lets
     the name truncate while the icon (flex-shrink:0) stays visible. */
  .author-id {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .avatar-sm {
    width: 1.8rem;
    height: 1.8rem;
    border-radius: 50%;
    flex-shrink: 0;
  }

  /* Flex item must allow shrinking below content size for ellipsis to engage. */
  .author-name {
    min-width: 0;
  }

  :global(.commit-row.selected) .col-author,
  :global(.commit-row.selected) .col-date,
  :global(.commit-row.selected) .col-hash {
    color: var(--text-selected);
    opacity: 0.8;
  }

  /* The cells, not the pinned row, which hides the graph beneath it. */
  :global(.meta-row.search-dim) :is(.col-status, .col-author, .col-hash, .col-date) { opacity: 0.3; }

  /* Signature status icon, shown when gitGraphPlus.showSignatureStatus is on,
     at the end of the column so the icons of all rows line up. Statuses load
     lazily per visible row via signatureStore (#73). */
  .sig-icon {
    flex-shrink: 0;
    margin-left: auto;
    font-size: 0.95em;
    vertical-align: middle;
  }

  .sig-icon-good {
    color: var(--status-success);
  }

  .sig-icon-unverified {
    color: var(--status-warning);
  }

  :global(:is(.commit-row, .meta-row).selected) .sig-icon { color: inherit; }
</style>
