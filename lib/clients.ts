/**
 * Client logos shown in place of the client name in commercial titles.
 * Titles follow "Client – Campaign"; when the client has a logo here the
 * name is swapped for the mark.
 */
export interface ClientLogo {
  name: string;
  src: string;
  /** Width ÷ height of the rendered mark. */
  aspect: number;
  /** Height relative to the surrounding text's font size. */
  scale: number;
}

const CLIENT_LOGOS: Record<string, ClientLogo> = {
  apple: { name: "Apple", src: "/assets/logos/apple.png", aspect: 0.83, scale: 1.5 },
  showrunner: { name: "Showrunner", src: "/assets/logos/showrunner.svg", aspect: 1756 / 1097, scale: 1.8 },
};

export interface ParsedTitle {
  client: string | null;
  campaign: string;
  logo: ClientLogo | null;
}

/** Split "Client – Campaign" (en dash or hyphen) into its parts. */
export function parseTitle(title: string): ParsedTitle {
  const match = title.match(/^(.+?)\s+[–—-]\s+(.+)$/);
  if (!match) return { client: null, campaign: title, logo: null };
  const client = match[1].trim();
  return {
    client,
    campaign: match[2].trim(),
    logo: CLIENT_LOGOS[client.toLowerCase()] ?? null,
  };
}
