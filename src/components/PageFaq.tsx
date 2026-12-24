import { useEffect } from "react";

export interface FaqItem {
  q: string;
  a: string;
}

interface PageFaqProps {
  heading: string;
  faqs: FaqItem[];
  className?: string;
  /** The page's address. Given one, the same questions are also marked up as its one FAQPage.
   *  Landing pages leave it out: landingJsonLd already marks theirs up. */
  url?: string;
}

/** A visible FAQ. Native details/summary keeps every answer in the prerendered HTML. */
export const PageFaq = ({ heading, faqs, className, url }: PageFaqProps) => {
  const jsonLd = url
    ? JSON.stringify({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        url,
        mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      })
    : null;

  useEffect(() => {
    if (!jsonLd) return;
    const script = document.createElement("script");
    script.type = "application/ld+json";
    // The prerender copies head JSON-LD that carries an id (src/prerender/entry.tsx).
    script.id = "ld-page-faq";
    script.text = jsonLd;
    document.head.appendChild(script);
    return () => script.remove();
  }, [jsonLd]);

  return (
    <section className={className}>
      <h2 className="font-fun text-2xl md:text-3xl text-foreground mb-6">{heading}</h2>
      <div className="w-full divide-y divide-border border-y border-border">
        {faqs.map((f) => (
          <details key={f.q} className="group py-4">
            <summary className="cursor-pointer list-none font-medium text-start text-foreground flex justify-between gap-4">
              {f.q}
              <span aria-hidden="true" className="transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="mt-3 text-muted-foreground">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
};
