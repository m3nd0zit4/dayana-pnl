import GiftsPageClient from "@/app/components/admin/crm/gifts/GiftsPageClient";
import { isCrmUiPreview } from "@/lib/auth/preview";

export const dynamic = "force-dynamic";

const RegalosPage = () => <GiftsPageClient preview={isCrmUiPreview()} />;

export default RegalosPage;
