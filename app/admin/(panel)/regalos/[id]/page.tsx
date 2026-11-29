import GiftDetailClient from "@/app/components/admin/crm/gifts/GiftDetailClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ enviar?: string }>;
};

const RegaloPage = async ({ params, searchParams }: PageProps) => {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return <GiftDetailClient id={id} autoSend={sp.enviar === "1"} />;
};

export default RegaloPage;
