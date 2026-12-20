import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  ChartNoAxesCombined,
  Check,
  ClipboardCheck,
  HandHeart,
  HeartHandshake,
  House,
  Layers,
  Menu,
  PackageCheck,
  PackageOpen,
  ShieldCheck,
  Truck,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { Brand } from "../components/shared/Brand";
import "./landing.css";

const navigation = [
  ["home", "Home"],
  ["about", "About"],
  ["how-it-works", "How It Works"],
  ["features", "Features"],
  ["impact", "Our Impact"],
] as const;
const steps = [
  {
    icon: HandHeart,
    title: "Donate",
    description:
      "Pledge essential supplies and choose a collection centre for your contribution.",
  },
  {
    icon: Warehouse,
    title: "Collect",
    description:
      "Collection centres confirm physical receipt and record the supplies in inventory.",
  },
  {
    icon: PackageCheck,
    title: "Allocate",
    description:
      "Available stock is matched with shelter requirements for administrator review.",
  },
  {
    icon: Truck,
    title: "Deliver",
    description:
      "Volunteers move supplies to shelters, where physical receipt is verified.",
  },
];
const roles = [
  {
    icon: HandHeart,
    name: "Donors",
    text: "Contribute essential supplies and connect your generosity with community needs.",
  },
  {
    icon: Warehouse,
    name: "Collection centres",
    text: "Receive donations, manage inventory and coordinate allocated deliveries.",
  },
  {
    icon: House,
    name: "Shelters",
    text: "Record supply requirements and verify the items that arrive at your door.",
  },
  {
    icon: Users,
    name: "Volunteers",
    text: "Help move essential supplies from collection centres to shelters.",
  },
  {
    icon: ShieldCheck,
    name: "Administrators",
    text: "Coordinate organizations, review allocations and oversee operations.",
  },
];
const features = [
  {
    icon: Layers,
    title: "Intelligent allocation",
    text: "Bring available inventory and shelter requirements together through a coordinated allocation process.",
  },
  {
    icon: PackageOpen,
    title: "Inventory management",
    text: "Keep received supplies visible across available, reserved, in-transit and verified delivery states.",
  },
  {
    icon: Truck,
    title: "Delivery coordination",
    text: "Give volunteers, collection centres and shelters a shared delivery workflow.",
  },
  {
    icon: ClipboardCheck,
    title: "Physical verification",
    text: "Record what actually arrived, including partial deliveries and zero receipt.",
  },
  {
    icon: ShieldCheck,
    title: "Discrepancy management",
    text: "Record differences between dispatched and received quantities for administrator review.",
  },
  {
    icon: ChartNoAxesCombined,
    title: "Analytics & reporting",
    text: "Understand campaign activity through operational summaries and downloadable reports.",
  },
  {
    icon: Users,
    title: "Organization management",
    text: "Bring collection centres, shelters and volunteer accounts into one coordinated workspace.",
  },
];

function JourneyIllustration() {
  return (
    <div
      className="landing-illustration"
      role="img"
      aria-label="Illustration of essential supplies connecting a collection centre with a shelter across a bridge"
    >
      <span className="landing-illustration-label">
        A connected journey of care
      </span>
      <svg
        className="landing-bridge"
        viewBox="0 0 520 320"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="265" cy="155" r="130" fill="#E8EFF5" />
        <circle cx="430" cy="67" r="15" fill="#F1D8B4" />
        <path
          d="M25 278C115 250 158 310 260 279C361 248 415 299 495 276"
          stroke="#B9CDD9"
          strokeWidth="2"
        />
        <path
          d="M85 225H435M128 225V125M392 225V125M128 140C210 245 310 245 392 140"
          stroke="#172B3A"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <path
          d="M170 181V224M215 204V224M260 213V224M305 204V224M350 181V224"
          stroke="#527A94"
          strokeWidth="4"
        />
        <path
          d="M110 125H146M374 125H410"
          stroke="#C58B39"
          strokeWidth="8"
          strokeLinecap="round"
        />
      </svg>
      <div className="landing-place landing-place-origin">
        <Warehouse aria-hidden="true" />
        <span>Collection centre</span>
      </div>
      <div className="landing-parcel">
        <PackageCheck aria-hidden="true" />
        <span>Essential supplies</span>
      </div>
      <div className="landing-place landing-place-destination">
        <House aria-hidden="true" />
        <span>Shelter</span>
      </div>
      <div className="landing-care-note">
        <HeartHandshake size={19} aria-hidden="true" />
        <span>People connected. Care coordinated.</span>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  return (
    <div className="landing-page" id="home">
      <header
        className="landing-header"
        onKeyDown={(event) => {
          if (event.key === "Escape" && menuOpen) {
            closeMenu();
            event.currentTarget
              .querySelector<HTMLButtonElement>(".landing-menu-toggle")
              ?.focus();
          }
        }}
      >
        <div className="landing-container landing-header-row">
          <Link to="/" aria-label="WarmBridge home" onClick={closeMenu}>
            <Brand />
          </Link>
          <nav className="landing-desktop-nav" aria-label="Main navigation">
            {navigation.map(([id, label]) => (
              <a key={id} href={`#${id}`}>
                {label}
              </a>
            ))}
          </nav>
          <div className="landing-header-actions">
            <Link className="landing-button landing-button-small" to="/login">
              Login <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <button
              className="landing-menu-toggle"
              type="button"
              aria-label={menuOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={menuOpen}
              aria-controls="landing-mobile-navigation"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? (
                <X aria-hidden="true" />
              ) : (
                <Menu aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        <nav
          id="landing-mobile-navigation"
          className="landing-mobile-nav"
          aria-label="Mobile navigation"
          hidden={!menuOpen}
        >
          {navigation.map(([id, label]) => (
            <a key={id} href={`#${id}`} onClick={closeMenu}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <main id="main-content">
        <section
          className="landing-container landing-hero"
          aria-labelledby="landing-title"
        >
          <div>
            <p className="landing-eyebrow">
              <span /> A shared purpose. A warmer community.
            </p>
            <h1 id="landing-title">
              Generosity,
              <br />
              connected.
              <br />
              <span>Warmth, delivered.</span>
            </h1>
            <p className="landing-hero-description">
              Connecting generosity with those who need it most. WarmBridge
              brings donors, collection centres, shelters and volunteers
              together to coordinate essential supplies with care.
            </p>
            <div className="landing-actions">
              <a className="landing-button" href="#about">
                Explore WarmBridge <ArrowDown size={17} aria-hidden="true" />
              </a>
              <Link className="landing-text-link" to="/login">
                Login to your account{" "}
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
            <p className="landing-hero-footnote">
              <ShieldCheck size={16} aria-hidden="true" /> From a donation
              pledge to a verified receipt.
            </p>
          </div>
          <JourneyIllustration />
        </section>
        <div className="landing-purpose-strip">
          <div className="landing-container">
            <span>One platform. A shared responsibility.</span>
            <p>
              Donate <i /> Collect <i /> Allocate <i /> Deliver <i /> Verify
            </p>
          </div>
        </div>
        <section
          id="about"
          className="landing-container landing-section landing-about"
          aria-labelledby="about-title"
        >
          <div>
            <p className="landing-eyebrow">Why WarmBridge</p>
            <h2 id="about-title">
              Good intentions deserve
              <br />a connected system.
            </h2>
          </div>
          <div>
            <p className="landing-lead">
              Essential supplies need more than a place to go. They need a
              coordinated way to get there.
            </p>
            <p>
              WarmBridge organizes the journey of donated supplies, from
              contribution and collection to allocation, delivery and
              verification. It brings disconnected records and handovers into
              one shared process.
            </p>
            <div className="landing-about-points">
              {[
                "Know what supplies are available",
                "Connect stock with shelter requirements",
                "Follow deliveries through physical verification",
              ].map((text) => (
                <p key={text}>
                  <Check size={17} aria-hidden="true" />
                  {text}
                </p>
              ))}
            </div>
          </div>
        </section>
        <section
          id="how-it-works"
          className="landing-workflow-band landing-section"
          aria-labelledby="workflow-title"
        >
          <div className="landing-container">
            <div className="landing-section-heading">
              <div>
                <p className="landing-eyebrow">How it works</p>
                <h2 id="workflow-title">Every contribution has a journey.</h2>
              </div>
              <p>
                Four connected steps, with physical receipt checks along the
                way.
              </p>
            </div>
            <ol className="landing-workflow">
              {steps.map(({ icon: Icon, title, description }, index) => (
                <li key={title}>
                  <div className="landing-step-top">
                    <span className="landing-icon">
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="landing-step-number">0{index + 1}</span>
                  </div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section
          className="landing-container landing-section"
          aria-labelledby="roles-title"
        >
          <div className="landing-section-heading">
            <div>
              <p className="landing-eyebrow">A place for every contribution</p>
              <h2 id="roles-title">Different roles. One shared purpose.</h2>
            </div>
            <p>Each workspace supports a different part of the journey.</p>
          </div>
          <div className="landing-roles">
            {roles.map(({ icon: Icon, name, text }) => (
              <article key={name}>
                <Icon aria-hidden="true" />
                <h3>{name}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
          <p className="landing-account-note">
            Already part of the network?{" "}
            <Link to="/login">Login to your existing account.</Link>
          </p>
        </section>
        <section
          id="features"
          className="landing-features-band landing-section"
          aria-labelledby="features-title"
        >
          <div className="landing-container">
            <div className="landing-section-heading">
              <div>
                <p className="landing-eyebrow">Built for coordination</p>
                <h2 id="features-title">
                  The details matter.
                  <br />
                  Keep them connected.
                </h2>
              </div>
              <p>
                Practical tools for the people behind each collection,
                allocation and delivery.
              </p>
            </div>
            <div className="landing-features">
              {features.map(({ icon: Icon, title, text }) => (
                <article key={title}>
                  <Icon aria-hidden="true" />
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section
          id="impact"
          className="landing-container landing-section landing-impact"
          aria-labelledby="impact-title"
        >
          <div>
            <p className="landing-eyebrow">
              Our impact starts with accountability
            </p>
            <h2 id="impact-title">
              A clearer picture.
              <br />
              At every handover.
            </h2>
            <p className="landing-lead">
              Designed to improve visibility and accountability across the
              distribution process.
            </p>
            <p>
              WarmBridge focuses on the work behind a meaningful contribution:
              recording physical receipts, keeping inventory accountable,
              managing shelter needs and making delivery outcomes visible.
            </p>
            <p className="landing-impact-note">
              A dispatched item is not yet a verified delivery. Shelter
              confirmation records what actually arrived.
            </p>
          </div>
          <div className="landing-accountability">
            <p className="landing-eyebrow">Care you can follow</p>
            {[
              [
                "Receipt recorded",
                "Collection centres confirm physical donations.",
              ],
              [
                "Needs and stock connected",
                "Requirements guide allocation decisions.",
              ],
              [
                "Delivery assigned",
                "Volunteers have a clear collection and destination.",
              ],
              [
                "Outcome verified",
                "Shelters record receipt; discrepancies remain visible.",
              ],
              [
                "Operations reviewed",
                "Administrators monitor records and reporting.",
              ],
            ].map(([title, text]) => (
              <div key={title}>
                <span>
                  <Check size={15} aria-hidden="true" />
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
        <section
          className="landing-container landing-cta"
          aria-labelledby="cta-title"
        >
          <HeartHandshake size={36} aria-hidden="true" />
          <h2 id="cta-title">
            Be part of a more connected
            <br />
            humanitarian network.
          </h2>
          <p>
            Contribute supplies. Coordinate collections. Support shelter needs.
            <br className="landing-desktop-break" /> Bring your work together
            with WarmBridge.
          </p>
          <Link className="landing-button landing-button-amber" to="/login">
            Login to WarmBridge <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </section>
      </main>
      <footer className="landing-container landing-footer">
        <div>
          <Link to="/" aria-label="WarmBridge home">
            <Brand />
          </Link>
          <p>
            Connecting people, essential supplies
            <br />
            and communities through coordinated care.
          </p>
        </div>
        <nav aria-label="Footer navigation">
          <a href="#about">About</a>
          <a href="#how-it-works">How it works</a>
          <a href="#features">Features</a>
          <Link to="/login">Login</Link>
        </nav>
        <div className="landing-footer-bottom">
          <span>© {new Date().getFullYear()} WarmBridge.</span>
          <span>A shared purpose. A warmer tomorrow.</span>
        </div>
      </footer>
    </div>
  );
}
