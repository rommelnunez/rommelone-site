import HomeLink from "./HomeLink";
import Image from "next/image";
import localFont from "next/font/local";

const wordmarkFont = localFont({
  src: "../public/fonts/monoton.ttf",
  weight: "400",
  style: "normal",
  display: "swap",
});

interface HeaderProps {
  title: string;
  subtitle1?: string;
  subtitle2?: string;
  enableDarkMode?: boolean;
  email?: string;
  socialUrl?: string;
  imdbUrl?: string;
  socialTitle?: string;
}

export default function Header({
  title,
  email,
  socialUrl,
  imdbUrl,
}: HeaderProps) {
  return (
    <header
      className="site-header pointer-events-none fixed top-0 left-0 right-0 z-50 flex items-center justify-between"
    >
      {/* Left — brand */}
      <HomeLink className="pointer-events-auto no-underline">
        <span
          className={`${wordmarkFont.className} text-2xl sm:text-3xl font-normal tracking-normal lowercase`}
          style={{ color: "var(--page-chrome-color, #ffffff)" }}
        >
          {title.toLowerCase()}
        </span>
      </HomeLink>

      {/* Right — icon links */}
      <nav className="pointer-events-auto flex items-center gap-6">
        {email && (
          <a
            href={`mailto:${email}`}
            className="opacity-70 hover:opacity-100 transition-opacity"
            aria-label="Email"
          >
            <Image
              src="/assets/icons/email.png"
              alt="Email"
              width={22}
              height={22}
              style={{ filter: "var(--page-chrome-icon-filter, none)" }}
              unoptimized
            />
          </a>
        )}
        {socialUrl && (
          <a
            href={socialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="opacity-70 hover:opacity-100 transition-opacity"
            aria-label="Instagram"
          >
            <Image
              src="/assets/icons/instagram.png"
              alt="Instagram"
              width={22}
              height={22}
              style={{ filter: "var(--page-chrome-icon-filter, none)" }}
              unoptimized
            />
          </a>
        )}
        {imdbUrl && (
          <a
            href={imdbUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="opacity-70 hover:opacity-100 transition-opacity"
            aria-label="IMDb"
          >
            <Image
              src="/assets/icons/imdb.png"
              alt="IMDb"
              width={34}
              height={22}
              style={{ filter: "var(--page-chrome-icon-filter, none)" }}
              unoptimized
            />
          </a>
        )}
      </nav>
    </header>
  );
}
