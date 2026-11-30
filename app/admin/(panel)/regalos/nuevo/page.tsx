import GiftNewClient from "@/app/components/admin/crm/gifts/GiftNewClient";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<{ desde?: string; tipo?: string }> };

const NuevoRegaloPage = async ({ searchParams }: PageProps) => {
  const { desde, tipo } = await searchParams;
  // `?tipo=campana`: campaña de venta (30-nov, «los regalos van a ser campañas»).
  return <GiftNewClient fromId={desde ?? null} initialKind={tipo === "campana" ? "campana" : "regalo"} />;
};

export default NuevoRegaloPage;
