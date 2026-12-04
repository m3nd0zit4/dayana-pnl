import FreeEventLanding from "@/app/components/webinar/FreeEventLanding";
import {
  pickVista,
  toFreeEventView,
} from "@/app/components/webinar/event-view";
import type { FreeWebinarPublic } from "@/lib/crm/free-webinar";
import { getCampaignLook } from "@/lib/site-campaign/store";

type Props = {
  webinar: FreeWebinarPublic;
  userCountry?: string | null;
  /** `?vista=navidad|normal`: vista previa de un diseño sin tocar nada. */
  vista?: string | string[];
};

/** La página de registro de un evento gratuito, con el look de la temporada. */
const FreeEventPage = async ({ webinar, userCountry, vista }: Props) => {
  const v = pickVista(vista);
  const look = await getCampaignLook({ forceDesign: v });
  // Nunca el enlace de la reunión en las props de un componente de cliente.
  return (
    <FreeEventLanding
      webinar={toFreeEventView(webinar)}
      userCountry={userCountry}
      vista={v}
      {...look}
    />
  );
};

export default FreeEventPage;
