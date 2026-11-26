import { describe, expect, it } from 'vitest';
import { parseCustomAwardCatalogBody } from '../src/net/custom_award_catalog_client';
import {
  catalogShowsDescription,
  catalogVisibilityFromRow,
  catalogVisibilityIsListed,
} from '../src/sim/custom_award_catalog_visibility';

describe('catalog visibility rule', () => {
  it('maps the stored row to hidden, title only, or full', () => {
    expect(catalogVisibilityFromRow(false, 'full')).toBe('secret');
    expect(catalogVisibilityFromRow(false, 'title_only')).toBe('secret');
    expect(catalogVisibilityFromRow(true, 'title_only')).toBe('title_only');
    expect(catalogVisibilityFromRow(true, 'full')).toBe('full');
    expect(catalogVisibilityFromRow(true, 'secret')).toBe('full');
  });

  it('lists everything except hidden', () => {
    expect(catalogVisibilityIsListed('secret')).toBe(false);
    expect(catalogVisibilityIsListed('title_only')).toBe(true);
    expect(catalogVisibilityIsListed('full')).toBe(true);
  });

  it('shows the description when full, or once anyone has earned it', () => {
    expect(catalogShowsDescription('title_only', 0)).toBe(false);
    expect(catalogShowsDescription('title_only', 1)).toBe(true);
    expect(catalogShowsDescription('full', 0)).toBe(true);
  });
});

describe('catalog client recipients', () => {
  it('parses who earned each achievement', () => {
    const rows = parseCustomAwardCatalogBody({
      enabled: true,
      entries: [
        {
          id: 1,
          title: 'MVP',
          description: 'Carried',
          authorName: 'Ann',
          maxGrants: null,
          grantsUsed: 2,
          exhausted: false,
          recipients: ['Bob', 'Cy', 7, ''],
          createdAt: 1,
        },
      ],
    });
    expect(rows?.[0].recipients).toEqual(['Bob', 'Cy']);
  });
});
