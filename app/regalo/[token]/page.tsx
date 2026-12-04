import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";

import { loadGiftAccess } from "@/lib/crm/gifts/access";
import { isSafeGiftUrl, renderGiftMessage } from "@/lib/crm/gifts/message";
import { prisma } from "@/lib/db";
import { personFirstName } from "@/lib/person-name";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Un regalo de Dayana",
  robots: { index: false, follow: false },
};

const button =
  "inline-flex items-center justify-center rounded-full border border-black/15 bg-[#141118] px-6 py-3 font-[font2] uppercase text-xs tracking-[0.25em] text-linen transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141118]";

export default async function GiftPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const gift = await loadGiftAccess(token);
  if (!gift) notFound();

  after(async () => {
    try {
      await prisma.giftDelivery.updateMany({
        where: { sendId: gift.sendId, contactId: gift.contactId, openedAt: null },
        data: { openedAt: new Date() },
      });
    } catch {
      /* abrir la página nunca debe fallar por esto */
    }
  });

  // «Pendiente» es el nombre de los checkouts sin datos, nunca un nombre.
  const rawName = gift.contactFirstName?.trim() ?? "";
  const message = renderGiftMessage(
    gift.content.message,
    rawName && rawName.toLowerCase() !== "pendiente" ? personFirstName(rawName) : null
  );
  const links = gift.links.filter((l) => l && typeof l.url === "string" && isSafeGiftUrl(l.url));
  const fileUrl = (id: string) => `/regalo/${token}/archivo/${encodeURIComponent(id)}`;

  return (
    <main data-nav-color="dark" className="relative min-h-screen bg-linen text-[#141118] overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-80"
        style={{
          background: [
            "radial-gradient(60% 40% at 15% 10%, color-mix(in oklab, var(--color-blush) 30%, transparent), transparent 60%)",
            "radial-gradient(50% 45% at 85% 90%, rgba(20,17,24,0.06), transparent 65%)",
          ].join(","),
        }}
      />
      <section className="relative px-4 lg:px-8 pt-36 lg:pt-44 pb-24 max-w-2xl mx-auto">
        <div className="font-[font2] uppercase text-xs tracking-[0.4em] text-black/55 mb-5">Para ti</div>
        <h1 className="font-[font2] uppercase text-4xl lg:text-6xl leading-[0.95] mb-4">
          Un regalo de Dayana para ti
        </h1>
        <p className="font-[font1] text-lg lg:text-xl text-black/70 mb-8 first-letter:uppercase break-words">
          {gift.content.title}
        </p>

        <div className="rounded-2xl border border-black/10 bg-white p-6 mb-8 shadow-[0_10px_30px_rgba(20,17,24,0.06)]">
          <p className="font-[font1] text-base lg:text-lg leading-relaxed whitespace-pre-line break-words">{message}</p>
        </div>

        {links.length > 0 && (
          <div className="flex flex-col gap-3 mb-8">
            {links.map((l, i) => (
              <a key={i} href={l.url} target="_blank" rel="noopener noreferrer" className={`${button} text-center`}>
                {l.label?.trim() || "Abrir"}
              </a>
            ))}
          </div>
        )}

        {gift.files.length > 0 && (
          <div className="flex flex-col gap-6">
            {gift.files.map((f) => (
              <div key={f.id} className="rounded-2xl border border-black/10 bg-white p-4 shadow-[0_10px_30px_rgba(20,17,24,0.06)]">
                {f.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={fileUrl(f.id)} alt={f.filename} className="w-full h-auto rounded-xl" />
                ) : f.kind === "video" ? (
                  <video controls playsInline preload="metadata" className="w-full rounded-xl bg-black">
                    <source src={fileUrl(f.id)} type={f.mimeType} />
                  </video>
                ) : f.kind === "audio" ? (
                  <div>
                    <div className="font-[font1] text-sm text-black/65 mb-3 break-words">{f.filename}</div>
                    <audio controls preload="metadata" className="w-full">
                      <source src={fileUrl(f.id)} type={f.mimeType} />
                    </audio>
                  </div>
                ) : (
                  <a href={fileUrl(f.id)} download={f.filename} className={`${button} w-full text-center`}>
                    Descargar {f.filename}
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
