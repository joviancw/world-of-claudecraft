import { describe, expect, it } from 'vitest';
import { resumePlayPanelSelector } from '../src/game/start_panel_resume';

describe('resumePlayPanelSelector', () => {
  const base = {
    hasToken: true,
    hasRealm: true,
    panelHidden: () => false,
  };

  it('resumes character select when the panel is still open in the play flow', () => {
    expect(resumePlayPanelSelector({ ...base, startPanel: 'charselect-panel' })).toBe(
      '#charselect-panel',
    );
  });

  it('does not resume when logged out or the panel is hidden', () => {
    expect(
      resumePlayPanelSelector({
        ...base,
        hasToken: false,
        startPanel: 'charselect-panel',
      }),
    ).toBeNull();
    expect(
      resumePlayPanelSelector({
        ...base,
        startPanel: 'charselect-panel',
        panelHidden: () => true,
      }),
    ).toBeNull();
  });

  it('does not resume character screens without a chosen realm', () => {
    expect(
      resumePlayPanelSelector({
        ...base,
        hasRealm: false,
        startPanel: 'charcreate-panel',
      }),
    ).toBeNull();
    expect(resumePlayPanelSelector({ ...base, hasRealm: false, startPanel: 'realm-panel' })).toBe(
      '#realm-panel',
    );
  });
});
