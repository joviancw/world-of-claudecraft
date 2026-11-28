import { describe, expect, it } from 'vitest';
import { nextCameraFreeState, updateFollowCameraYaw } from '../src/game/camera_follow';

describe('nextCameraFreeState (left-drag orbit leaves the camera put)', () => {
  it('a left-drag orbit makes the camera free', () => {
    expect(nextCameraFreeState(false, false, true)).toBe(true);
  });

  it('stays free after the orbit ends, so walking does not pull the camera back', () => {
    expect(nextCameraFreeState(true, false, false)).toBe(true);
  });

  it('right-drag steering hands the heading back to the camera and ends the free state', () => {
    expect(nextCameraFreeState(true, true, false)).toBe(false);
  });

  it('steering wins when a left orbit and right steering overlap', () => {
    expect(nextCameraFreeState(true, true, true)).toBe(false);
  });

  it('a camera that was never orbited is not free', () => {
    expect(nextCameraFreeState(false, false, false)).toBe(false);
  });
});

describe('updateFollowCameraYaw with a free camera', () => {
  const walking = {
    frameDt: 1 / 20,
    mouselook: false,
    moving: true,
    orbiting: false,
    clickMoving: false,
  };

  it('does not settle the camera back behind the character while walking', () => {
    const next = updateFollowCameraYaw({
      ...walking,
      camYaw: 1.5,
      interpFacing: 0,
      lastInterpFacing: 0,
      freeCamera: true,
    });
    expect(next.camYaw).toBe(1.5);
  });

  it('still settles the camera behind the character when it is not free', () => {
    const next = updateFollowCameraYaw({
      ...walking,
      camYaw: 1.5,
      interpFacing: 0,
      lastInterpFacing: 0,
      freeCamera: false,
    });
    expect(next.camYaw).toBeLessThan(1.5);
    expect(next.camYaw).toBeGreaterThan(0);
  });

  it('keyboard turning still carries the camera with the character', () => {
    const next = updateFollowCameraYaw({
      ...walking,
      moving: false,
      camYaw: 1.0,
      interpFacing: 0.4,
      lastInterpFacing: 0.2,
      freeCamera: true,
    });
    expect(next.camYaw).toBeGreaterThan(1.0);
  });

  it('a left-drag then walking forward keeps the dragged camera angle', () => {
    let camYaw = 0;
    let lastInterpFacing: number | null = 0;
    const facing = 0;
    // Orbit: the player drags the camera to the right while standing still.
    for (let i = 0; i < 10; i++) {
      camYaw += 0.05;
      ({ camYaw, lastInterpFacing } = updateFollowCameraYaw({
        ...walking,
        moving: false,
        orbiting: true,
        camYaw,
        interpFacing: facing,
        lastInterpFacing,
        freeCamera: true,
      }));
    }
    const dragged = camYaw;
    // Release, then walk forward for three seconds with the camera free.
    for (let i = 0; i < 60; i++) {
      ({ camYaw, lastInterpFacing } = updateFollowCameraYaw({
        ...walking,
        camYaw,
        interpFacing: facing,
        lastInterpFacing,
        freeCamera: true,
      }));
    }
    expect(camYaw).toBeCloseTo(dragged, 10);
  });
});

describe('Left-Drag Camera Stays Put setting', () => {
  const walking = {
    frameDt: 1 / 20,
    mouselook: false,
    moving: true,
    orbiting: false,
    clickMoving: false,
  };

  it('off: the camera is never free, so an orbit settles back behind the character', () => {
    const next = updateFollowCameraYaw({
      ...walking,
      camYaw: 1.5,
      interpFacing: 0,
      lastInterpFacing: 0,
      orbiting: true,
      cameraStaysAfterOrbit: false,
    });
    expect(next.freeCamera).toBe(false);
    const released = updateFollowCameraYaw({
      ...walking,
      camYaw: 1.5,
      interpFacing: 0,
      lastInterpFacing: 0,
      freeCamera: next.freeCamera,
      cameraStaysAfterOrbit: false,
    });
    expect(released.camYaw).toBeLessThan(1.5);
  });

  it('on (the default): an orbit leaves the camera free for the next frame', () => {
    const orbit = updateFollowCameraYaw({
      ...walking,
      moving: false,
      camYaw: 1.5,
      interpFacing: 0,
      lastInterpFacing: 0,
      orbiting: true,
      cameraStaysAfterOrbit: true,
    });
    expect(orbit.freeCamera).toBe(true);
    expect(
      updateFollowCameraYaw({ ...walking, camYaw: 1.5, interpFacing: 0, lastInterpFacing: 0 })
        .freeCamera,
    ).toBe(false);
  });
});
