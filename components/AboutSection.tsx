import Image from "next/image";
import type { AboutContent } from "@/lib/about";

interface AboutSectionProps {
  about: AboutContent;
  sectionRef: React.Ref<HTMLElement>;
}

export default function AboutSection({ about, sectionRef }: AboutSectionProps) {
  return (
    <section
      ref={sectionRef}
      id="about"
      aria-labelledby="about-heading"
      className="about-section select-text"
    >
      <h2 id="about-heading" className="about-heading font-normal tracking-normal">
        {about.heading}
      </h2>
      {/* Our own markdown from _data/about.md, rendered on the server. */}
      <div className="about-text" dangerouslySetInnerHTML={{ __html: about.html }} />
      {about.image && (
        <div className="about-photo">
          <Image
            src={about.image}
            alt={about.imageAlt}
            width={1920}
            height={1920}
            sizes="(max-width: 768px) 100vw, 20vw"
            className="h-auto w-full"
          />
        </div>
      )}
    </section>
  );
}
