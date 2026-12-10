import { useState, useEffect } from "react";
import { ChevronDown, Menu, X } from "lucide-react";
import { Link, useLocation } from "wouter";
import { SiInstagram } from "react-icons/si";
import logoImage from "@assets/ChatGPT_Image_Jan_4,_2026,_09_11_18_AM_1767514346359.png";

const navLinks = [
  { label: "About",    href: "/about" },
  { label: "Events",   href: "/events" },
  { label: "ACCESS",   href: "/access",  sub: [{ label: "ACCESS CAM", href: "/cam" }] },
  { label: "Gallery",  href: "/gallery", sub: [{ label: "ACCESS CAM", href: "/cam" }] },
  { label: "Services", href: "/services" },
  { label: "Contact",  href: "/contact" },
];

export default function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [location] = useLocation();

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 50);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Close mobile menu on route change
  useEffect(() => { setIsMobileMenuOpen(false); }, [location]);

  const isActive = (href: string) =>
    href === "/" ? location === "/" : location.startsWith(href);

  return (
    <nav
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isScrolled ? "bg-black border-b border-white/10" : "bg-transparent"
      }`}
      data-testid="navbar"
    >
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <div className="flex items-center justify-between h-28 sm:h-32">
          {/* Logo */}
          <Link href="/" className="flex items-center" data-testid="nav-logo">
            <img
              src={logoImage}
              alt="After Dark Socials"
              className="h-24 sm:h-28 w-auto"
            />
          </Link>

          {/* Desktop nav */}
          <div className="hidden md:flex items-center gap-8">
            {navLinks.map((link) => (
              <div key={link.href} className="relative group">
                <Link
                  href={link.href}
                  className={`flex items-start gap-1 text-xs uppercase tracking-[0.2em] font-medium transition-colors ${
                    isActive(link.href) ? "text-white" : "text-white/75 hover:text-white"
                  }`}
                  data-testid={`nav-link-${link.label.toLowerCase()}`}
                >
                  <span>
                    {link.label}
                    {isActive(link.href) && (
                      <span className="block h-px bg-[#c72d28] mt-1 w-full" />
                    )}
                  </span>
                  {link.sub && <ChevronDown className="w-3 h-3 mt-0.5" aria-hidden="true" />}
                </Link>
                {link.sub && (
                  // The padding bridges the gap so the menu stays open while the mouse moves down to it
                  <div className="absolute left-1/2 -translate-x-1/2 top-full pt-4 invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 transition-opacity">
                    <div className="bg-black border border-white/15 py-1 whitespace-nowrap">
                      {link.sub.map((item) => (
                        <Link
                          key={item.href}
                          href={item.href}
                          className="block px-5 py-3 text-xs uppercase tracking-[0.2em] font-medium text-white/80 hover:text-white hover:bg-white/10"
                          data-testid={`nav-sublink-${link.label.toLowerCase()}`}
                        >
                          {item.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
            <a
              href="https://www.instagram.com/afterdarksocials.mu"
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/70 hover:text-white transition-colors"
              data-testid="nav-instagram-link"
              aria-label="Instagram"
            >
              <SiInstagram className="w-4 h-4" />
            </a>
            <Link
              href="/events"
              className="px-5 py-2 bg-[#c72d28] text-white text-xs uppercase tracking-[0.15em] font-bold hover:bg-[#a82421] transition-colors"
              data-testid="nav-tickets-link"
            >
              Get Tickets
            </Link>
            <a
              href="https://chat.whatsapp.com/LSCbHsSjnDt17WyJF0KXtO"
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 py-2 bg-[#c72d28] text-white text-xs uppercase tracking-[0.15em] font-bold hover:bg-[#a82421] transition-colors"
              data-testid="nav-join-link"
            >
              Join Us
            </a>
          </div>

          {/* Mobile toggle */}
          <div className="md:hidden flex items-center gap-3">
            <Link
              href="/events"
              className="px-4 py-2.5 bg-[#c72d28] text-white text-xs uppercase tracking-[0.15em] font-bold hover:bg-[#a82421] transition-colors"
              data-testid="mobile-nav-tickets-link"
            >
              Get Tickets
            </Link>
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="p-2 text-white"
              data-testid="mobile-menu-button"
              aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={isMobileMenuOpen}
            >
              {isMobileMenuOpen ? <X className="w-8 h-8" /> : <Menu className="w-8 h-8" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile menu — full-screen opaque overlay, independent of the nav's own scroll-based background */}
      {isMobileMenuOpen && (
        <div
          className="md:hidden fixed inset-x-0 top-28 bottom-0 bg-black overflow-y-auto"
          data-testid="mobile-menu"
        >
          <div className="px-6 py-6">
            {navLinks.map((link) => (
              <div key={link.href}>
              <Link
                href={link.href}
                className={`block w-full text-left px-0 py-4 text-sm uppercase tracking-[0.2em] font-medium transition-colors border-b border-white/10 ${
                  isActive(link.href) ? "text-white" : "text-white/75"
                }`}
                data-testid={`mobile-nav-link-${link.label.toLowerCase()}`}
              >
                {link.label}
              </Link>
              {link.sub?.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="block pl-6 py-3.5 text-sm uppercase tracking-[0.2em] text-[#e6bf5c] border-b border-white/10"
                  data-testid={`mobile-nav-sublink-${link.label.toLowerCase()}`}
                >
                  ↳ {item.label}
                </Link>
              ))}
              </div>
            ))}
            <a
              href="https://chat.whatsapp.com/LSCbHsSjnDt17WyJF0KXtO"
              target="_blank"
              rel="noopener noreferrer"
              className="block mt-6 px-5 py-4 bg-[#c72d28] text-white text-sm uppercase tracking-[0.15em] font-bold text-center hover:bg-[#a82421] transition-colors"
              data-testid="mobile-nav-join-link"
            >
              Join Us
            </a>
          </div>
        </div>
      )}
    </nav>
  );
}
