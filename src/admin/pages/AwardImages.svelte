<script lang="ts">
  import { onMount } from 'svelte';
  import type { AwardImageAdminStatus } from '../types';
  import { apiGet } from '../api';
  import { type AdminLoadFailure, classifyAdminLoadFailure } from '../load_failure';
  import PermissionDenied from '../components/PermissionDenied.svelte';
  import { auth } from '../state/auth.svelte';
  import { LIVE_REFRESH_MS, poll } from '../state/poll';
  import { t } from '../i18n';
  import { fmtNumber, fmtRelative } from '../format';
  import Panel from '../components/Panel.svelte';
  import {
    AWARD_IMAGE_STATUS_ORDER,
    awardImageOpenCount,
    awardImageStateLabel,
    awardImageStatusLabel,
  } from '../award_image_labels';

  // Windows Award Image service: connectivity, the durable request queue, and recent
  // errors (server/award_image_admin_routes.ts). ops.perf gated; the server never
  // sends the API key or any request header.
  let status = $state<AwardImageAdminStatus | null>(null);
  let failed = $state<AdminLoadFailure>('none');

  const when = (ms: number | null): string =>
    ms && ms > 0 ? fmtRelative(new Date(ms).toISOString()) : t('common.never');
  const yesNo = (v: boolean): string => (v ? t('awardImages.yes') : t('awardImages.no'));
  const nextCheck = $derived(
    status?.service.nextCheckAt
      ? t('awardImages.inSeconds', {
          seconds: Math.max(0, Math.round((status.service.nextCheckAt - Date.now()) / 1000)),
        })
      : t('common.never'),
  );

  async function refresh(): Promise<void> {
    try {
      status = await apiGet<AwardImageAdminStatus>('/admin/api/award-images');
      failed = 'none';
    } catch (err) {
      if (!auth.handleAuthFailure(err)) failed = classifyAdminLoadFailure(err);
    }
  }

  onMount(() => poll(refresh, LIVE_REFRESH_MS));
</script>

<Panel title={t('awardImages.title')}>
  <p class="intro">{t('awardImages.intro')}</p>
  {#if failed === 'forbidden'}
    <PermissionDenied />
  {:else if failed === 'error'}
    <div class="empty">{t('awardImages.loadFailed')}</div>
  {:else if status}
    {#if !status.enabled}
      <p class="note">{t('awardImages.disabled')}</p>
    {/if}

    <h3>{t('awardImages.serviceHeading')}</h3>
    <table class="kv">
      <tbody>
        <tr>
          <th>{t('awardImages.field.state')}</th>
          <td class="state state-{status.service.state}">{awardImageStateLabel(status.service.state)}</td>
        </tr>
        {#if status.service.origin}
          <tr><th>{t('awardImages.field.address')}</th><td>{status.service.origin}</td></tr>
        {/if}
        <tr><th>{t('awardImages.field.lastCheck')}</th><td>{when(status.service.lastCheckedAt)}</td></tr>
        <tr><th>{t('awardImages.field.lastOnline')}</th><td>{when(status.service.lastOnlineAt)}</td></tr>
        <tr><th>{t('awardImages.field.nextCheck')}</th><td>{nextCheck}</td></tr>
        <tr>
          <th>{t('awardImages.field.failures')}</th>
          <td>{fmtNumber(status.service.consecutiveFailures)}</td>
        </tr>
        {#if status.service.health}
          <tr>
            <th>{t('awardImages.field.generator')}</th>
            <td>{yesNo(status.service.health.generatorReady)}</td>
          </tr>
          <tr>
            <th>{t('awardImages.field.accepting')}</th>
            <td>{yesNo(status.service.health.acceptingJobs)}</td>
          </tr>
          <tr>
            <th>{t('awardImages.field.remoteQueue')}</th>
            <td>
              {t('awardImages.remoteQueueValue', {
                queued: fmtNumber(status.service.health.queuedJobs),
                running: fmtNumber(status.service.health.runningJobs),
              })}
            </td>
          </tr>
        {/if}
        {#if status.service.lastError}
          <tr>
            <th>{t('awardImages.field.lastError')}</th>
            <td>
              <code>{status.service.lastError.code}</code>
              {status.service.lastError.message}
              {#if status.service.lastError.at > 0}({when(status.service.lastError.at)}){/if}
            </td>
          </tr>
        {/if}
      </tbody>
    </table>

    <h3>{t('awardImages.queueHeading')}</h3>
    <p class="note">
      {t('awardImages.field.openRequests')}: {fmtNumber(awardImageOpenCount(status.counts))}
    </p>
    <table>
      <thead>
        <tr>
          <th>{t('awardImages.col.status')}</th>
          <th class="num">{t('awardImages.col.count')}</th>
        </tr>
      </thead>
      <tbody>
        {#each AWARD_IMAGE_STATUS_ORDER as s (s)}
          <tr>
            <td>{awardImageStatusLabel(s)}</td>
            <td class="num">{fmtNumber(status.counts[s] ?? 0)}</td>
          </tr>
        {/each}
      </tbody>
    </table>

    <h3>{t('awardImages.errorsHeading')}</h3>
    {#if status.recentErrors.length === 0}
      <p class="note">{t('awardImages.noErrors')}</p>
    {:else}
      <table>
        <thead>
          <tr>
            <th>{t('awardImages.col.when')}</th>
            <th>{t('awardImages.col.request')}</th>
            <th>{t('awardImages.col.award')}</th>
            <th>{t('awardImages.col.status')}</th>
            <th>{t('awardImages.col.code')}</th>
            <th>{t('awardImages.col.message')}</th>
          </tr>
        </thead>
        <tbody>
          {#each status.recentErrors as e (e.requestId)}
            <tr>
              <td>{when(e.at)}</td>
              <td><code>{e.requestId.slice(0, 8)}</code></td>
              <td>{e.templateId ?? ''}</td>
              <td>{awardImageStatusLabel(e.localStatus)}</td>
              <td><code>{e.code ?? ''}</code></td>
              <td>{e.message ?? ''}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  {/if}
</Panel>

<style>
  .intro,
  .note {
    margin: 0 0 1rem;
    color: var(--text-soft);
    max-width: 70ch;
  }
  h3 {
    margin: 1.25rem 0 0.5rem;
    font-size: var(--font-size-table);
    color: var(--text-soft);
  }
  table.kv th {
    text-align: left;
    font-weight: 500;
    color: var(--text-soft);
    width: 14rem;
  }
  .state-online {
    color: var(--color-success, var(--text-bright));
  }
  .state-offline,
  .state-auth_failed,
  .state-misconfigured {
    color: var(--color-danger);
  }
</style>
