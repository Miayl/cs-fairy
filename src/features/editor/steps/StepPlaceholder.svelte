<script lang="ts">
  interface Props {
    title: string;
    description: string;
  }

  let { title, description }: Props = $props();
</script>

<section class="placeholder">
  <h2>{title}</h2>
  <p>{description}</p>
</section>

<style>
  .placeholder {
    display: grid;
    place-content: center;
    gap: 0.5rem;
    min-height: 20rem;
    padding: 2rem;
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-md);
    text-align: center;
  }

  h2 {
    margin: 0;
    font-size: 1.25rem;
  }

  p {
    max-width: 34rem;
    margin: 0;
    color: var(--color-text-muted);
  }
</style>
