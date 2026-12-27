<script lang="ts">
  let { name, color }: { name: string; color: string } = $props();
</script>

<span class="badge" style:background={color}>{name}</span>
