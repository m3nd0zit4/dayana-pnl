import GiftNewClient from "@/app/components/admin/crm/gifts/GiftNewClient";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<{ desde?: string }> };

const NuevoRegaloPage = async ({ searchParams }: PageProps) => {
  const { desde } = await searchParams;
  return <GiftNewClient fromId={desde ?? null} />;
};

export default NuevoRegaloPage;
