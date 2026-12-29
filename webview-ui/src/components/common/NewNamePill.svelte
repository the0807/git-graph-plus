<script lang="ts">
  // The badge of what a modal is about to make. Until it has a name, it says
  // what that is ("New branch"), fainter than a name.
  import { ifCut, tooltip } from '../../lib/actions/tooltip';

  interface Props {
    /** The color: which part it is in the modal. */
    role: 'source' | 'target' | 'tag';
    icon: string;
    name: string;
    placeholder: string;
    /** Before the name, also before the placeholder (`feature/`). */
    prefix?: string;
    /** The full form of the name, for the tooltip. Without it, a name that is cut has one. */
    full?: string;
  }

  let { role, icon, name, placeholder, prefix = '', full }: Props = $props();
</script>

<span use:tooltip={name ? full ?? ifCut(prefix + name) : undefined} class="modal-pill modal-pill--{role}"><i class="codicon codicon-{icon}"></i><span class="modal-pill-text">{prefix}{#if name}{name}{:else}<span class="unnamed">{placeholder}</span>{/if}</span></span>

<style>
  .unnamed { color: var(--text-secondary); }
</style>
