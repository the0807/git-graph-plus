<script lang="ts">
  /** The warning (or note) line under a modal's options. Give `html` for a
   *  string built with tHtml(), or `text` for plain text. */
  interface Props {
    html?: string;
    text?: string;
    icon?: 'warning' | 'info';
    /** `danger` for what loses work (commits a rebase drops). */
    tone?: 'warning' | 'danger';
    /** `status` for a note that shouldn't interrupt a screen reader. */
    role?: 'alert' | 'status';
    class?: string;
  }

  let { html, text, icon = 'warning', tone = 'warning', role = 'alert', class: extraClass = '' }: Props = $props();
</script>

<p class="modal-warning {extraClass}" class:modal-warning--danger={tone === 'danger'} {role}>
  <i class="codicon codicon-{icon}"></i>
  {#if html !== undefined}
    <span>{@html html}</span>
  {:else}
    <span>{text}</span>
  {/if}
</p>
