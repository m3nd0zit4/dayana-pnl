import { existsSync } from "node:fs";
import path from "node:path";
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

// «Quién te acompaña» con un antes y un después (como la referencia). Hasta
// que la dueña apruebe las fotos y estén en public/campanas, sale la de siempre.
const ABOUT_BEFORE = "/campanas/dayana-antes.webp";
const ABOUT_AFTER = "/campanas/dayana-despues.webp";
const inPublic = (p: string) =>
  existsSync(path.join(process.cwd(), "public", p));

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
      aboutBefore={inPublic(ABOUT_BEFORE) ? ABOUT_BEFORE : null}
      aboutAfter={inPublic(ABOUT_AFTER) ? ABOUT_AFTER : null}
      {...look}
    />
  );
};

export default FreeEventPage;
