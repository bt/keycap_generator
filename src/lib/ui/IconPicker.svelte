<script lang="ts">
  import {
    loadStyleIcons,
    getStyleIcons,
    filterIcons,
    DEFAULT_ICON_STYLE,
    ICON_STYLES,
    type IconInfo,
    type IconStyle,
  } from '../services/icons'
  import { Search } from 'lucide-svelte'
  import * as Tabs from '@/lib/components/ui/tabs'

  export let onSelect: (iconName: string, style: IconStyle) => void = () => {}

  let searchQuery = ''
  let selectedStyle: IconStyle = DEFAULT_ICON_STYLE
  let styleIcons: IconInfo[] = []
  let loading = false
  let loadError: string | null = null
  let scrollContainer: HTMLElement | null = null

  const BATCH_SIZE = 200
  let displayLimit = BATCH_SIZE
  let loadRequestId = 0

  function normalize(s: string): string {
    return s.toLowerCase().replace(/\s+/g, ' ').trim()
  }

  async function fetchStyle(style: IconStyle) {
    const requestId = ++loadRequestId
    const cached = getStyleIcons(style)
    if (cached) {
      styleIcons = cached
      loading = false
      loadError = null
      return
    }

    loading = true
    loadError = null
    try {
      const icons = await loadStyleIcons(style)
      if (requestId !== loadRequestId) return
      styleIcons = icons
    } catch (error) {
      if (requestId !== loadRequestId) return
      styleIcons = []
      loadError = error instanceof Error ? error.message : 'Failed to load icons'
    } finally {
      if (requestId === loadRequestId) {
        loading = false
      }
    }
  }

  $: void fetchStyle(selectedStyle)
  $: query = normalize(searchQuery)
  $: allMatchingIcons = query.length === 0 ? styleIcons : filterIcons(styleIcons, query)
  $: visibleIcons = allMatchingIcons.slice(0, displayLimit)
  $: hasMore = displayLimit < allMatchingIcons.length

  $: if (query !== undefined) {
    displayLimit = BATCH_SIZE
  }

  function handleSelect(iconName: string) {
    onSelect(iconName, selectedStyle)
  }

  function handleScroll(e: Event) {
    const target = e.target as HTMLElement
    const scrollTop = target.scrollTop
    const scrollHeight = target.scrollHeight
    const clientHeight = target.clientHeight

    if (scrollHeight - scrollTop - clientHeight < 100 && hasMore) {
      displayLimit += BATCH_SIZE
    }
  }

  function handleStyleChange(style: string) {
    selectedStyle = style as IconStyle
    displayLimit = BATCH_SIZE
    if (scrollContainer) {
      scrollContainer.scrollTop = 0
    }
  }
</script>

<div class="w-80">
  <!-- Header with search -->
  <div class="p-3 border-b">
    <div class="flex items-center justify-between mb-2">
      <h3 class="text-sm font-semibold">Font Awesome</h3>
    </div>
    <div class="relative">
      <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
      <input
        type="text"
        class="w-full rounded-md border bg-background px-2 py-1.5 pl-8 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        placeholder="Search icons…"
        bind:value={searchQuery}
      />
    </div>
    <!-- Style tabs -->
    <Tabs.Root value={selectedStyle} onValueChange={handleStyleChange} class="mt-2">
      <Tabs.List class="w-full grid grid-cols-5">
        {#each ICON_STYLES as style}
          <Tabs.Trigger value={style.value} class="px-1 text-[11px]">{style.label}</Tabs.Trigger>
        {/each}
      </Tabs.List>
    </Tabs.Root>
  </div>

  <!-- Icon grid with scroll detection -->
  <div class="h-64 overflow-y-auto p-2" bind:this={scrollContainer} onscroll={handleScroll}>
    {#if loading}
      <div class="flex items-center justify-center h-32 text-sm text-muted-foreground">Loading icons…</div>
    {:else if loadError}
      <div class="flex items-center justify-center h-32 px-3 text-center text-xs text-destructive">{loadError}</div>
    {:else if visibleIcons.length === 0}
      <div class="flex items-center justify-center h-32 text-sm text-muted-foreground">No icons found</div>
    {:else}
      <div class="grid grid-cols-4 gap-2">
        {#each visibleIcons as icon (icon.name)}
          <button
            type="button"
            class="flex flex-col items-center justify-center gap-1 p-2 rounded-md border border-transparent hover:bg-accent hover:border-border transition-colors group"
            onclick={() => handleSelect(icon.name)}
            title={icon.displayName}
          >
            <svg
              viewBox="0 0 {icon.width} {icon.height}"
              preserveAspectRatio="xMidYMid meet"
              class="size-6 text-muted-foreground group-hover:text-foreground transition-colors"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d={icon.path} />
            </svg>
            <span
              class="text-xs text-muted-foreground group-hover:text-foreground truncate w-full text-center transition-colors"
            >
              {icon.displayName}
            </span>
          </button>
        {/each}
      </div>

      {#if hasMore}
        <div class="text-center py-2 text-xs text-muted-foreground">Scroll for more...</div>
      {/if}
    {/if}
  </div>

  <!-- Footer -->
  <div class="px-3 py-2 border-t text-xs text-muted-foreground text-center">
    Showing {visibleIcons.length} of {allMatchingIcons.length} icon{allMatchingIcons.length !== 1 ? 's' : ''}
    {#if query}
      matching "{searchQuery}"
    {/if}
  </div>
</div>
