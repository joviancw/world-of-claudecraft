// Website host: the hub's sources built from the REST Api (the account's first
// character is the giver, exactly as the old homepage hub did).

import { fetchCustomAwardCatalog } from '../../net/custom_award_catalog_client';
import { customAwardTemplatesClient } from '../../net/custom_award_templates_client';
import { customAwardsClient } from '../../net/custom_awards_client';
import { userSoundsClient } from '../../net/friend_award_user_sounds_client';
import type { Api } from '../../net/online';
import {
  accountPortraitPanelShellHtml,
  mountAccountPortraitPanel,
} from '../account_portrait_panel';
import {
  pokeCustomAwardGameInbox,
  pokeCustomAwardHomeInbox,
  pokeCustomAwardRealmActivity,
} from '../custom_award_notify_poke';
import { armCustomAwardGiverBatchCelebration } from '../custom_award_celebration_batch';
import { celebrateCustomAwardOnShell } from '../custom_award_shell_reveal';
import type { FriendAwardsHubHost, FriendAwardsSession } from './host';

export function webFriendAwardsHost(api: Api): FriendAwardsHubHost {
  let cached: { token: string; session: FriendAwardsSession | null } | null = null;
  return {
    soundBase: api.base,
    userSounds: userSoundsClient(() => ({ base: api.base, token: api.token ?? '' })),
    signedIn: () => Boolean(api.token),
    async session() {
      const token = api.token;
      if (!token) return null;
      if (cached && cached.token === token && cached.session) return cached.session;
      const chars = await api.characters();
      const first = chars[0];
      if (!first) return null;
      const auth = () => ({ base: api.base, token, characterId: first.id });
      const session: FriendAwardsSession = {
        templates: customAwardTemplatesClient(auth),
        awards: customAwardsClient(auth),
        giverName: first.name,
      };
      cached = { token, session };
      return session;
    },
    catalog: () => fetchCustomAwardCatalog(api.base, 50, 0),
    onIssued(info) {
      if ((info.recipientNames?.length ?? 0) > 1) {
        armCustomAwardGiverBatchCelebration(info.title, info.giverName);
      }
      celebrateCustomAwardOnShell(
        {
          recipientName: info.recipientName,
          title: info.title,
          description: info.description,
          giverName: info.giverName,
          ...(info.reveal
            ? {
                recipientAccountId: info.reveal.recipientAccountId,
                recipientPortraitUpdatedAt: info.reveal.recipientPortraitUpdatedAt,
                ...(info.reveal.alertSoundUrl ? { alertSoundUrl: info.reveal.alertSoundUrl } : {}),
                ...(info.reveal.imageUrl ? { imageUrl: info.reveal.imageUrl } : {}),
                ...(info.reveal.imagePending ? { imagePending: true } : {}),
              }
            : {}),
        },
        { isRecipient: false },
      );
      pokeCustomAwardRealmActivity();
      pokeCustomAwardHomeInbox();
      pokeCustomAwardGameInbox();
    },
    mountPortrait(el) {
      el.innerHTML = accountPortraitPanelShellHtml();
      void mountAccountPortraitPanel(el, api.base, api.token ?? '');
    },
  };
}
