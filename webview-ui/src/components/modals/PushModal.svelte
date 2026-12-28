<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import type { PushForceChoice } from '../../lib/defaults-shape';
  import { splitUpstreamRef } from '../../../../src/git/upstream-ref';
  import { REMOTES_PREFIX } from '../../../../src/git/ref-names';
  import { untrack } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import type { CommitRange } from '../../lib/types';
  import ColorSelect from '../common/ColorSelect.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { remoteOptions, withRemoteAddress } from '../../lib/remote-address';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    branchName: string;
    /** What is pushed when there is no `commit`: HEAD, or another branch's full ref. */
    source?: string;
    hasUpstream: boolean;
    upstream: string;
    remotes: Array<{ name: string }>;
    /** Existing remote-tracking branch names (e.g. `origin/main`), used to tell
     *  an update of an existing remote branch from a brand-new one. */
    remoteBranches?: string[];
    initialRemote: string;
    /** `upstream` is a branch of this repository: nothing is pushed there. */
    upstreamIsLocal?: boolean;
    /** The remote git pushes this branch to by its config, if it names one. */
    pushRemote?: string;
    /** "Push up to here": push only up to this commit; later commits stay local. */
    commit?: { hash: string; abbreviatedHash: string; subject: string } | null;
    onClose: () => void;
    onPush: (options: { forceMode: PushForceChoice; setUpstream: boolean; remote: string; allTags: boolean; toUpstream: boolean }) => void;
  }

  let { branchName, source = 'HEAD', hasUpstream, upstream, upstreamIsLocal = false, remotes, remoteBranches = [], initialRemote, pushRemote, commit = null, onClose, onPush }: Props = $props();

  /** The remote part of `upstream`; remote names may contain '/'. */
  const upstreamRemote = $derived(hasUpstream && !upstreamIsLocal ? splitUpstreamRef(upstream, remotes.map(r => r.name)).remote : '');

  let selectedRemote = $state(untrack(() => {
    if (pushRemote) return pushRemote;
    if (upstreamRemote) return upstreamRemote;
    if (remotes.some(r => r.name === initialRemote)) return initialRemote;
    return remotes[0]?.name ?? initialRemote;
  }));
  let forceMode = $state<PushForceChoice>(defaultsStore.current.push.force);
  // No upstream yet: honour the saved default for setting one.
  // Pushing an already-tracked branch to another remote: never retarget the
  // upstream unless the user opts in.
  let setUpstream = $state(untrack(() => hasUpstream ? false : defaultsStore.current.push.setUpstream));
  let allTags = $state(defaultsStore.current.push.allTags);

  // Pushing to the tracked upstream stays a bare `git push`; any other remote
  // is an explicit `git push <remote> refs/heads/<branch>` (#68). So is the
  // upstream's remote when config pushes elsewhere (remote.pushDefault): a
  // bare push would go there instead.
  const toUpstream = $derived(hasUpstream && !!upstreamRemote && selectedRemote === upstreamRemote
    && (!pushRemote || pushRemote === upstreamRemote));
  const pushTarget = $derived(toUpstream ? upstream : `${selectedRemote}/${branchName}`);
  // Renamed since the upstream was set (#97): the backend publishes under the
  // new name and retargets the upstream, so show that target, not the old one.
  const upstreamRenamed = $derived(hasUpstream && !!upstreamRemote && upstream !== `${upstreamRemote}/${branchName}`);

  // The target pill as text around a ref path, so a long path is cut while
  // "new (" / " (upstream)" stay whole.
  function targetParts(remote: string): { pre: string; path: string; post: string } {
    // The tag tells the tracked branch apart from the other remotes' ones,
    // so with a single remote there is nothing to tell apart.
    if (hasUpstream && remote === upstreamRemote && !upstreamRenamed) {
      return { pre: '', path: upstream, post: remotes.length > 1 ? ` (${t('push.upstreamTag')})` : '' };
    }
    const target = `${remote}/${branchName}`;
    if (remoteBranches.includes(target)) return { pre: '', path: target, post: '' };
    const [pre, post = ''] = t('push.new', { target: '\u0000' }).split('\u0000');
    return { pre, path: target, post };
  }

  function targetLabel(remote: string): string {
    const { pre, path, post } = targetParts(remote);
    return `${pre}${path}${post}`;
  }

  const target = $derived(targetParts(selectedRemote));

  // What this push sends: the commits up to the pushed one that the target
  // branch lacks, or, for a new remote branch, that no ref of the remote has.
  const pushRange = $derived.by((): CommitRange | null => {
    if (!selectedRemote) return null;
    const to = commit?.hash ?? source;
    return remoteBranches.includes(target.path)
      ? { kind: 'between', from: target.path, to }
      : { kind: 'notOnRemote', remote: selectedRemote, to };
  });

  // What a forced push drops from the target branch, as of the last fetch.
  const overwrittenRange = $derived<CommitRange | null>(forceMode !== 'none' && remoteBranches.includes(target.path)
    ? { kind: 'between', from: commit?.hash ?? source, to: REMOTES_PREFIX + target.path }
    : null);
</script>

<Modal title={t('push.title')} {onClose} wide>
  <p class="modal-desc">{commit ? t('push.descUpToCommit', { commit: commit.abbreviatedHash }) : t('push.desc')}</p>
  <div class="modal-context-card">
    {#if commit}
      <span use:tooltip={`${commit.abbreviatedHash} ${commit.subject}`} class="modal-pill modal-pill--source"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{commit.abbreviatedHash}</span></span>
    {:else}
      <span use:tooltip={ifCut(branchName)} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchName}</span></span>
    {/if}
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={withRemoteAddress(targetLabel(selectedRemote), selectedRemote)} class="modal-pill modal-pill--target"><i class="codicon codicon-cloud"></i><span class="pill-path">{#if target.pre}<span class="pill-affix">{target.pre}</span>{/if}<span class="modal-pill-text">{target.path}</span>{#if target.post}<span class="pill-affix">{target.post}</span>{/if}</span></span>
  </div>
  <CommitRangeList range={pushRange} label={t('push.commits')} emptyText={t('push.noCommits')} />
  {#if remotes.length > 1}
    <div class="modal-form-group">
      <div class="modal-field-label" id="push-remote-label">{t('push.remote')}</div>
      <ColorSelect labelledby="push-remote-label"
        options={remoteOptions(remotes.map(r => r.name)).map(o => ({ ...o, flag: hasUpstream && o.value === upstreamRemote ? t('push.upstreamTag') : undefined }))}
        value={selectedRemote}
        onChange={(v) => { selectedRemote = v; }}
        showDot={false}
      />
    </div>
  {/if}
  {#if !toUpstream}
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={setUpstream} />
        <span>{t('push.setUpstreamTo', { target: pushTarget })}</span>
      </label>
    </div>
  {/if}
  <!-- "All tags" could carry the later (still local) commits along, so it
       doesn't apply to Push up to here. -->
  {#if !commit}
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={allTags} />
        <span>{t('push.pushAllTags')}</span>
      </label>
    </div>
  {/if}
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox"
        checked={forceMode === 'with-lease'}
        onchange={() => { forceMode = forceMode === 'with-lease' ? 'none' : 'with-lease'; }} />
      <span>{t('push.forceWithLease')}</span>
      <span class="modal-flag-badge">--force-with-lease</span>
      <span class="modal-flag-badge">--force-if-includes</span>
    </label>
  </div>
  <div class="modal-form-group">
    <label class="modal-checkbox modal-checkbox--danger">
      <input type="checkbox"
        checked={forceMode === 'force'}
        onchange={() => { forceMode = forceMode === 'force' ? 'none' : 'force'; }} />
      <span>{t('push.force')}</span>
      <span class="modal-flag-badge">--force</span>
    </label>
  </div>
  <CommitRangeList range={overwrittenRange} label={t('push.overwritten')} />
  <div class="modal-footer">
    {#if forceMode === 'with-lease'}
      <ModalWarning html={tHtml('push.forceWithLeaseWarning')} />
    {:else if forceMode === 'force'}
      <ModalWarning html={tHtml('push.forceWarning')} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <!-- --force can drop others' commits from the remote: a danger button, which Enter doesn't press. -->
      <button class={forceMode === 'force' ? 'danger-btn' : 'primary'} onclick={() => onPush({ forceMode, setUpstream: !toUpstream && setUpstream, remote: selectedRemote, allTags: !commit && allTags, toUpstream })}>{t('push.push')}</button>
    </div>
  </div>
</Modal>

<style>
  /* "new (" + path + ")": only the path shrinks, cut at the end like every pill. */
  .pill-path {
    display: inline-flex;
    min-width: 0;
    overflow: hidden;
  }
  .pill-affix {
    flex-shrink: 0;
    white-space: pre;
  }
</style>
