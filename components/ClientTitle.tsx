import { parseTitle } from "@/lib/clients";

interface ClientTitleProps {
  title: string;
  className?: string;
}

/**
 * Renders "Client – Campaign" with the client's logo centered above the
 * campaign name. The mark is a CSS mask filled with currentColor, so it
 * follows the text color.
 */
export default function ClientTitle({ title, className = "" }: ClientTitleProps) {
  const { logo, campaign } = parseTitle(title);
  if (!logo) return <span className={className}>{title}</span>;

  const height = `${logo.scale}em`;
  return (
    <span className={`client-title ${className}`}>
      <span
        role="img"
        aria-label={logo.name}
        className="client-logo"
        style={{
          height,
          width: `calc(${height} * ${logo.aspect})`,
          maskImage: `url("${logo.src}")`,
          WebkitMaskImage: `url("${logo.src}")`,
        }}
      />
      <span className="sr-only"> – </span>
      <span>{campaign}</span>
    </span>
  );
}
