<script lang="ts">
  interface Props {
    name:
      | 'arrow-down'
      | 'arrow-left'
      | 'arrow-right'
      | 'arrow-up'
      | 'bold-lines'
      | 'check'
      | 'corners'
      | 'close'
      | 'expand'
      | 'eye'
      | 'eye-off'
      | 'filter'
      | 'github'
      | 'help'
      | 'info'
      | 'intersections'
      | 'keyboard'
      | 'minus'
      | 'pencil'
      | 'pin'
      | 'plus'
      | 'redo'
      | 'reset-waves'
      | 'rotate-ccw'
      | 'rotate-cw'
      | 'rows'
      | 'save'
      | 'scan'
      | 'shapes'
      | 'download'
      | 'columns'
      | 'diagonal-backslash'
      | 'diagonal-slash'
      | 'split-cell'
      | 'straighten'
      | 'strands'
      | 'sun'
      | 'moon'
      | 'trash'
      | 'trash-line'
      | 'undo'
      | 'upload'
      | 'waves';
  }

  let { name }: Props = $props();
</script>

<svg
  viewBox="0 0 24 24"
  width="18"
  height="18"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  data-icon={name}
>
  {#if name === 'pencil'}
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
  {:else if name === 'pin'}
    <path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z" />
    <circle cx="12" cy="9" r="2.5" />
  {:else if name === 'bold-lines'}
    <path d="M4 7h16" stroke-width="3" />
    <path d="M4 12h16" />
    <path d="M4 17h16" stroke-width="3" />
  {:else if name === 'corners'}
    <path d="M4 9V5a1 1 0 0 1 1-1h4" />
    <path d="M15 4h4a1 1 0 0 1 1 1v4" />
    <path d="M20 15v4a1 1 0 0 1-1 1h-4" />
    <path d="M9 20H5a1 1 0 0 1-1-1v-4" />
  {:else if name === 'check'}
    <path d="m5 12 4 4L19 6" />
  {:else if name === 'close'}
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  {:else if name === 'trash'}
    <path d="M3 6h18" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
  {:else if name === 'trash-line'}
    <path d="M2 5h9" stroke-width="3" />
    <path d="M6 12h15" />
    <path d="M9 12v7a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-7" />
    <path d="M12 12v-2h4v2" />
    <path d="M14 15v3" />
    <path d="M17 15v3" />
  {:else if name === 'expand'}
    <path d="M8 3H5a2 2 0 0 0-2 2v3" />
    <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
    <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
    <path d="M3 16v3a2 2 0 0 0 2 2h3" />
  {:else if name === 'plus'}
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  {:else if name === 'github'}
    <path
      fill="currentColor"
      stroke="none"
      d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3Z"
    />
  {:else if name === 'help'}
    <circle cx="12" cy="12" r="10" />
    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    <path d="M12 17h.01" />
  {:else if name === 'info'}
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4" />
    <path d="M12 8h.01" />
  {:else if name === 'intersections'}
    <path d="M4 12h16" />
    <path d="M12 4v16" />
    <circle cx="12" cy="12" r="2.5" />
  {:else if name === 'keyboard'}
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M6 9h.01" />
    <path d="M10 9h.01" />
    <path d="M14 9h.01" />
    <path d="M18 9h.01" />
    <path d="M7 13h.01" />
    <path d="M11 13h.01" />
    <path d="M15 13h.01" />
    <path d="M8 16h8" />
  {:else if name === 'minus'}
    <path d="M5 12h14" />
  {:else if name === 'undo'}
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  {:else if name === 'redo'}
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  {:else if name === 'arrow-left'}
    <path d="m12 19-7-7 7-7" />
    <path d="M19 12H5" />
  {:else if name === 'arrow-right'}
    <path d="m12 5 7 7-7 7" />
    <path d="M5 12h14" />
  {:else if name === 'arrow-up'}
    <path d="m5 12 7-7 7 7" />
    <path d="M12 19V5" />
  {:else if name === 'arrow-down'}
    <path d="M12 5v14" />
    <path d="m19 12-7 7-7-7" />
  {:else if name === 'upload'}
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <path d="m17 8-5-5-5 5" />
    <path d="M12 3v12" />
  {:else if name === 'rotate-ccw'}
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  {:else if name === 'rotate-cw'}
    <path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
  {:else if name === 'reset-waves'}
    <path d="M4 10a8 8 0 1 1 2 5.3" />
    <path d="M4 5v5h5" />
    <path d="M2 19c1.4-2.8 3.2-2.8 4.6 0s3.2 2.8 4.6 0 3.2-2.8 4.6 0 3.2 2.8 4.6 0" />
  {:else if name === 'eye'}
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  {:else if name === 'eye-off'}
    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
    <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
    <path d="m2 2 20 20" />
  {:else if name === 'filter'}
    <path d="M3 5h18" />
    <path d="M6 12h12" />
    <path d="M10 19h4" />
  {:else if name === 'waves'}
    <path d="M2 12c1.5-4 3.5-4 5 0s3.5 4 5 0 3.5-4 5 0 3.5 4 5 0" />
  {:else if name === 'rows'}
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 9.7h18" />
    <path d="M3 14.3h18" />
  {:else if name === 'columns'}
    <rect x="5" y="3" width="14" height="18" rx="2" />
    <path d="M9.7 3v18" />
    <path d="M14.3 3v18" />
  {:else if name === 'download'}
    <path d="M12 3v12" />
    <path d="m7 10 5 5 5-5" />
    <path d="M5 21h14" />
  {:else if name === 'shapes'}
    <rect x="3" y="3" width="10" height="10" rx="1.5" />
    <circle cx="16" cy="16" r="4.5" />
    <path d="M3 21l4-7 4 7Z" />
  {:else if name === 'scan'}
    <path d="M3 7V5a2 2 0 0 1 2-2h2" />
    <path d="M17 3h2a2 2 0 0 1 2 2v2" />
    <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
    <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
    <circle cx="11" cy="11" r="3" />
    <path d="m13.5 13.5 3.5 3.5" />
  {:else if name === 'save'}
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
    <path d="M17 21v-8H7v8" />
    <path d="M7 3v5h8" />
  {:else if name === 'strands'}
    <path d="M4 17c2-6 5-10 9-7s6 3 7-5" />
  {:else if name === 'straighten'}
    <path d="M5 4h14l2 16H3L5 4Z" />
    <path d="M12 4v16" />
    <path d="M4 12h16" />
  {:else if name === 'sun'}
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2" />
    <path d="M12 20v2" />
    <path d="m4.93 4.93 1.42 1.42" />
    <path d="m17.65 17.65 1.42 1.42" />
    <path d="M2 12h2" />
    <path d="M20 12h2" />
    <path d="m6.35 17.65-1.42 1.42" />
    <path d="m19.07 4.93-1.42 1.42" />
  {:else if name === 'moon'}
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
  {:else if name === 'split-cell'}
    <rect x="4" y="4" width="16" height="16" rx="1.5" />
    <path d="M20 4 4 20" />
  {:else if name === 'diagonal-backslash'}
    <rect x="4" y="4" width="16" height="16" rx="1.5" />
    <path d="M4 4 20 20" />
  {:else if name === 'diagonal-slash'}
    <rect x="4" y="4" width="16" height="16" rx="1.5" />
    <path d="M20 4 4 20" />
  {/if}
</svg>
