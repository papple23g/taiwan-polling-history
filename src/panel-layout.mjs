export function workspaceNeedsFlow(contentWidth, workspaceHeight) {
  // Leave room for the filter rail, a readable chart and the compact table.
  return contentWidth < 940 || workspaceHeight < 600;
}

/** Compute vertical scroll delta to keep playback controls and chart data points in view. */
export function playbackScrollDelta({ viewportTop, viewportBottom, playbackTop, chartTop, chartBottom, margin = 4 } = {}) {
  if (![viewportTop, viewportBottom, playbackTop, chartTop, chartBottom, margin].every(Number.isFinite)) return 0;
  if (viewportBottom <= viewportTop) return 0;
  if (playbackTop >= viewportTop && chartBottom <= viewportBottom) return 0;
  const alignPlayback = playbackTop - (viewportTop + margin);
  const chartMid = (chartTop + chartBottom) / 2;
  if (chartMid - alignPlayback <= viewportBottom - 40) return Math.abs(alignPlayback) < 2 ? 0 : alignPlayback;
  const centerChart = chartMid - (viewportTop + viewportBottom) / 2;
  return Math.abs(centerChart) < 2 ? 0 : centerChart;
}
