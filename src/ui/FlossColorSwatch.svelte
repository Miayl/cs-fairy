<script lang="ts">
  interface Props {
    color: string;
    class?: string;
  }

  let { color, class: className = '' }: Props = $props();
</script>

<span class={`floss-color-swatch ${className}`.trim()} style={`background-color: ${color}`}></span>

<style>
  .floss-color-swatch {
    display: block;
    width: 100%;
    height: 100%;
    background-clip: padding-box;
  }
</style>
