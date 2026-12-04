import { CalendarDays } from "lucide-react";
import type { ResolvedCampaign } from "@/lib/site-campaign/rules";
import LocalInstantText from "@/app/components/datetime/LocalInstantText";

type Props = {
  campaign: ResolvedCampaign;
  userCountry: string | null;
  className?: string;
};

/** Línea bajo el botón: cuándo es el evento, o qué es la llamada. */
const CampaignWhen = ({ campaign, userCountry, className = "" }: Props) => {
  if (campaign.action === "evento" && campaign.event?.startsAtIso) {
    return (
      <p className={`flex items-center gap-2 font-[font1] text-sm ${className}`}>
        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <span className="sr-only">Fecha: </span>
          <LocalInstantText
            startsAtIso={campaign.event.startsAtIso}
            mode={campaign.event.startsAtHasTime ? "datetimeWithPlace" : "date"}
            userCountry={userCountry}
            placeholder="…"
          />
          {" · en vivo y gratis"}
        </span>
      </p>
    );
  }
  if (campaign.action === "llamada") {
    return (
      <p className={`font-[font1] text-sm ${className}`}>
        Sesión gratuita de {campaign.callMinutes} minutos · sin compromiso
      </p>
    );
  }
  return null;
};

export default CampaignWhen;
