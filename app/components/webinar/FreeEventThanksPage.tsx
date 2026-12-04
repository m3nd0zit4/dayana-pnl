import FreeEventThanks from "@/app/components/webinar/FreeEventThanks";
import { pickVista, toFreeEventView } from "@/app/components/webinar/event-view";
import type { FreeWebinarPublic } from "@/lib/crm/free-webinar";
import { getFreeEventConfirmation } from "@/lib/free-event-confirmation/store";
import { getFreeEventPremium } from "@/lib/free-event-premium/store";
import { getCampaignLook } from "@/lib/site-campaign/store";

type Props = {
  event: FreeWebinarPublic;
  userCountry?: string | null;
  vista?: string | string[];
};

/** La página de «gracias» de un evento gratuito, con el look de la temporada. */
const FreeEventThanksPage = async ({ event, userCountry, vista }: Props) => {
  const [look, premium, video] = await Promise.all([
    getCampaignLook({ forceDesign: pickVista(vista) }),
    getFreeEventPremium(event.id),
    getFreeEventConfirmation(event.id),
  ]);
  return (
    <FreeEventThanks
      event={toFreeEventView(event)}
      premium={premium}
      video={video}
      userCountry={userCountry}
      {...look}
    />
  );
};

export default FreeEventThanksPage;
