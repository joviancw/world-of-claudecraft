import { describe, expect, it } from 'vitest';
import {
  parseWebPlayCountdownDurationSeconds,
  startWebPlayCountdownAt,
  webPlayLaunchStatusArm,
} from '../server/web_play_launch';
import {
  formatWebPlayCountdownClock,
  parseWebPlayStatus,
  shouldArmWebPlayFinaleGoOnPhase,
  WEB_PLAY_BLOCKED_PLAY_PANEL_IDS,
  getWebPlayLaunchPhase,
  webPlayCountdownRemainingMs,
  webPlayLaunchPhase,
  webPlayLaunchView,
} from '../src/ui/web_play_launch_gate';
import { webPlayFinaleTick } from '../src/ui/web_play_launch_finale';

describe('web play launch gate', () => {
  it('parses status and resolves phases', () => {
    expect(webPlayLaunchView(1000, {})).toEqual({ phase: 'off', unlock_at_ms: null });
    expect(webPlayLaunchView(1000, { web_play: { locked: true } })).toMatchObject({
      phase: 'awards_only',
      unlock_at_ms: null,
    });
    expect(
      webPlayLaunchView(5000, { web_play: { locked: true, unlock_at_ms: 10_000 } }),
    ).toMatchObject({ phase: 'countdown', unlock_at_ms: 10_000 });
    expect(
      webPlayLaunchView(20_000, { web_play: { locked: true, unlock_at_ms: 10_000 } }),
    ).toMatchObject({ phase: 'live', unlock_at_ms: 10_000 });
    expect(
      webPlayLaunchView(20_000, { web_play: { locked: false, unlock_at_ms: 10_000 } }),
    ).toMatchObject({ phase: 'live' });
  });

  it('formats countdown clock strings', () => {
    expect(formatWebPlayCountdownClock(65_000)).toBe('1:05');
    expect(formatWebPlayCountdownClock(3_661_000)).toBe('1:01:01');
  });

  it('counts remaining ms toward unlock', () => {
    expect(webPlayCountdownRemainingMs(1000, 5000)).toBe(4000);
    expect(webPlayCountdownRemainingMs(6000, 5000)).toBe(0);
  });

  it('parseWebPlayStatus rejects malformed arms', () => {
    expect(parseWebPlayStatus({ web_play: null })).toBeNull();
    expect(parseWebPlayStatus({ web_play: { locked: false } })).toEqual({ locked: false });
  });

  it('webPlayLaunchPhase handles unlock boundary', () => {
    const arm = { locked: true, unlock_at_ms: 1000 };
    expect(webPlayLaunchPhase(999, arm)).toBe('countdown');
    expect(webPlayLaunchPhase(1000, arm)).toBe('live');
  });

  it('tracks blocked play panels and launch phase', () => {
    expect(WEB_PLAY_BLOCKED_PLAY_PANEL_IDS.has('charselect-panel')).toBe(true);
    expect(WEB_PLAY_BLOCKED_PLAY_PANEL_IDS.has('login-panel')).toBe(false);
    expect(getWebPlayLaunchPhase()).toBe('off');
  });

  it('arms GO overlay only on countdown to live', () => {
    expect(shouldArmWebPlayFinaleGoOnPhase('countdown', 'live')).toBe(true);
    expect(shouldArmWebPlayFinaleGoOnPhase('countdown', 'countdown')).toBe(false);
    expect(shouldArmWebPlayFinaleGoOnPhase('awards_only', 'live')).toBe(false);
    expect(shouldArmWebPlayFinaleGoOnPhase(null, 'live')).toBe(false);
  });
});

describe('web play launch finale tick', () => {
  it('shows 5..1 in the last five seconds', () => {
    const unlock = 15_000;
    expect(webPlayFinaleTick(9000, unlock, 'countdown')).toBe('hidden');
    expect(webPlayFinaleTick(14_900, unlock, 'countdown')).toBe(1);
    expect(webPlayFinaleTick(13_500, unlock, 'countdown')).toBe(2);
    expect(webPlayFinaleTick(12_500, unlock, 'countdown')).toBe(3);
    expect(webPlayFinaleTick(11_500, unlock, 'countdown')).toBe(4);
    expect(webPlayFinaleTick(10_500, unlock, 'countdown')).toBe(5);
    expect(webPlayFinaleTick(15_000, unlock, 'countdown')).toBe('go');
  });
});

describe('server web play launch', () => {
  it('builds public status arms', () => {
    expect(webPlayLaunchStatusArm(false, null, 0)).toBeNull();
    expect(webPlayLaunchStatusArm(true, null, 0)).toEqual({ locked: true });
    expect(webPlayLaunchStatusArm(true, 100, 50)).toEqual({ locked: true, unlock_at_ms: 100 });
    expect(webPlayLaunchStatusArm(true, 100, 150)).toEqual({ locked: false, unlock_at_ms: 100 });
  });

  it('starts countdown at an absolute unlock time', () => {
    const first = startWebPlayCountdownAt(1000, 60, null);
    expect(first).toEqual({ started: true, active: true, unlock_at_ms: 61_000 });
    const second = startWebPlayCountdownAt(2000, 60, first.unlock_at_ms);
    expect(second.started).toBe(false);
    expect(second.unlock_at_ms).toBe(61_000);
  });

  it('validates duration_seconds', () => {
    expect(parseWebPlayCountdownDurationSeconds({ duration_seconds: 30 })).toEqual({
      ok: true,
      durationSeconds: 30,
    });
    expect(parseWebPlayCountdownDurationSeconds({ duration_seconds: 0 }).ok).toBe(false);
    expect(parseWebPlayCountdownDurationSeconds(null).ok).toBe(false);
  });
});
