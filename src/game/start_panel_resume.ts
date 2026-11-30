/** Play-flow panels the nav "Play" tab should restore without re-running realm entry. */
export const RESUMABLE_PLAY_PANEL_IDS = new Set([
  'charselect-panel',
  'charcreate-panel',
  'realm-panel',
]);

export function resumePlayPanelSelector(input: {
  startPanel: string | undefined;
  panelHidden: (panelId: string) => boolean;
  hasToken: boolean;
  hasRealm: boolean;
}): string | null {
  if (!input.hasToken) return null;
  const panelId = input.startPanel;
  if (!panelId || !RESUMABLE_PLAY_PANEL_IDS.has(panelId)) return null;
  if (input.panelHidden(panelId)) return null;
  if (panelId !== 'realm-panel' && !input.hasRealm) return null;
  return `#${panelId}`;
}
