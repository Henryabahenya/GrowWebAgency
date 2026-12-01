import React, { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const API = import.meta.env.VITE_API_BASE_URL || "/api/v1";
async function api(path, options = {}) {
  const response = await fetch(API + path, {
    method: options.method || "GET",
    credentials: "include",
    headers: options.body ? { "content-type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success === false) {
    const error = new Error(
      result?.message || "Request could not be completed.",
    );
    error.status = response.status;
    error.code = result?.code;
    throw error;
  }
  return result?.data ?? result;
}

function Button({ children, secondary = false, ...props }) {
  return (
    <button
      className={"button" + (secondary ? " button-secondary" : "")}
      {...props}
    >
      {children}
    </button>
  );
}
function Notice({ children, error = false }) {
  return children ? (
    <div
      className={"notice" + (error ? " notice-error" : "")}
      role={error ? "alert" : "status"}
    >
      {children}
    </div>
  ) : null;
}
function Brand({ onClick }) {
  return (
    <button className="brand" onClick={onClick}>
      <span className="brand-mark">G</span>
      <span>
        GrowWeb<span className="brand-light">Agency</span>
      </span>
    </button>
  );
}

function Header({ user, navigate, logout }) {
  return (
    <header className="site-header">
      <Brand onClick={() => navigate("home")} />
      <nav aria-label="Main navigation">
        <button onClick={() => navigate("services")}>Services</button>
        <button onClick={() => navigate("portfolio")}>Portfolio</button>
        <button onClick={() => navigate("approach")}>Our approach</button>
        <button onClick={() => navigate("contact")}>Contact</button>
      </nav>
      <div className="header-actions">
        {user ? (
          <>
            <button className="nav-login" onClick={() => navigate("dashboard")}>
              My workspace
            </button>
            <button
              className="header-logout-button"
              onClick={logout}
              type="button"
              aria-label="Log out"
            >
              Log out
            </button>
          </>
        ) : (
          <>
            <button className="nav-login" onClick={() => navigate("login")}>
              Sign in
            </button>
            <Button onClick={() => navigate("project-request")}>
              Start a project ↗
            </Button>
          </>
        )}
      </div>
    </header>
  );
}

function Home({ navigate }) {
  const [services, setServices] = useState(null);
  useEffect(() => {
    api("/services")
      .then((data) => setServices(data.services || []))
      .catch(() => setServices([]));
  }, []);
  const offerings = services?.slice(0, 3) || [];
  return (
    <>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">
              <i /> Independent digital studio
            </p>
            <h1>
              Good work.
              <br />
              <em>Real growth.</em>
            </h1>
            <p className="hero-lead">
              We make thoughtful digital experiences for teams ready to move
              forward.
            </p>
            <div className="hero-actions">
              <Button onClick={() => navigate("register")}>
                Tell us about your project ↗
              </Button>
              <button
                className="text-button"
                onClick={() => navigate("services")}
              >
                Explore what we do ↓
              </button>
            </div>
          </div>
          <div
            className="hero-art"
            aria-label="Abstract geometric GrowWebAgency illustration"
          >
            <div className="orbit orbit-a" />
            <div className="orbit orbit-b" />
            <div className="sun" />
            <div className="shape shape-a" />
            <div className="shape shape-b" />
            <span>BUILD / GROW / REPEAT</span>
          </div>
          <div className="hero-foot">
            <span>Strategy meets craft.</span>
            <span>Scroll to explore ↓</span>
          </div>
        </section>
        <section className="intro-section">
          <div>
            <p className="eyebrow">A practical creative partner</p>
            <h2>
              From first idea
              <br />
              to what comes next.
            </h2>
          </div>
          <p>
            The right digital work makes your next step clearer. We bring
            strategy, design and engineering together to help your business show
            up well and work better.
          </p>
        </section>
        <section className="services-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">What we do</p>
              <h2>Useful by design.</h2>
            </div>
            <button
              className="text-button"
              onClick={() => navigate("services")}
            >
              All services ↗
            </button>
          </div>
          <div className="service-grid">
            {offerings.map((service, i) => (
              <article className="service-card" key={service._id}>
                <span className="service-index">0{i + 1}</span>
                <h3>{service.name}</h3>
                <p>{service.description}</p>
                <span className="service-price">
                  {service.priceFrom
                    ? "From " + service.priceFrom
                    : "Made for your goals"}
                </span>
              </article>
            ))}
            {services?.length === 0 && (
              <article className="service-card">
                <span className="service-index">✳</span>
                <h3>Let’s talk about your goals</h3>
                <p>
                  Share what you are planning and our team can help shape the
                  right scope.
                </p>
                <button
                  className="text-button"
                  onClick={() => navigate("register")}
                >
                  Start a conversation ↗
                </button>
              </article>
            )}
          </div>
        </section>
        <section className="capability-preview">
          <div>
            <p className="eyebrow">A feel for our work</p>
            <h2>
              Strategy, design
              <br />
              and digital craft.
            </h2>
            <p>
              Explore the capabilities we bring to each engagement. We are
              preparing verified project case studies for this space.
            </p>
          </div>
          <button
            className="capability-tile"
            onClick={() => navigate("portfolio")}
          >
            <span>STUDIO CAPABILITIES</span>
            <strong>Ideas into useful digital experiences</strong>
            <i>Explore capabilities ↗</i>
          </button>
        </section>
        <section className="cta-band">
          <div>
            <p className="eyebrow">Have something in mind?</p>
            <h2>Let’s make the next move.</h2>
          </div>
          <Button onClick={() => navigate("project-request")}>
            Start a project ↗
          </Button>
        </section>
      </main>
      <Footer navigate={navigate} />
    </>
  );
}

function ContentPage({ page, navigate, user }) {
  const [services, setServices] = useState([]);
  const [error, setError] = useState("");
  const [serviceQuery, setServiceQuery] = useState("");
  useEffect(() => {
    if (page === "services")
      api("/services")
        .then((d) => setServices(d.services || []))
        .catch((e) => setError(e.message));
  }, [page]);
  const filteredServices = services.filter((item) =>
    `${item.name} ${item.description} ${item.category || ""}`
      .toLowerCase()
      .includes(serviceQuery.toLowerCase()),
  );
  return (
    <>
      <main className="content-page">
        {page === "services" && (
          <>
            <p className="eyebrow">Our services</p>
            <h1 className="page-title">
              Good ideas,
              <br />
              <em>made useful.</em>
            </h1>
            <p className="page-lead">
              A focused set of services to help you launch, improve and grow.
            </p>
            <Notice error>{error}</Notice>
            <label className="service-search">
              Find a service
              <input
                type="search"
                value={serviceQuery}
                onChange={(event) => setServiceQuery(event.target.value)}
                placeholder="Search services"
              />
            </label>
            <div className="service-list">
              {filteredServices.map((item, i) => (
                <article key={item._id} className="service-row">
                  <span className="service-index">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <h2>{item.name}</h2>
                    <p>{item.description}</p>
                  </div>
                  <span>
                    {item.priceFrom
                      ? "From " + item.priceFrom
                      : "Let’s discuss"}
                  </span>
                </article>
              ))}
              {!filteredServices.length && !error && (
                <Empty
                  title={
                    services.length
                      ? "No services match that search"
                      : "Our service list is being prepared"
                  }
                  text={
                    services.length
                      ? "Try another service name or clear your search."
                      : "Get in touch to talk through what you need."
                  }
                />
              )}
            </div>
            <Button onClick={() => navigate("project-request")}>
              Request a project consultation ↗
            </Button>
          </>
        )}
        {page === "portfolio" && (
          <>
            <p className="eyebrow">Selected capabilities</p>
            <h1 className="page-title">
              Good work,
              <br />
              <em>in progress.</em>
            </h1>
            <p className="page-lead">
              Our portfolio is being prepared. These are the kinds of work our
              studio can shape with you; they are service areas, not published
              client case studies.
            </p>
            <div className="capability-grid">
              {[
                {
                  n: "01",
                  title: "Digital foundations",
                  text: "Websites and product experiences designed around real user needs.",
                },
                {
                  n: "02",
                  title: "Brand expression",
                  text: "Clear visual systems and content that help a business show up consistently.",
                },
                {
                  n: "03",
                  title: "Growth experiences",
                  text: "Landing pages, campaign journeys and practical improvements for conversion.",
                },
                {
                  n: "04",
                  title: "Ongoing partnership",
                  text: "Thoughtful iteration and technical support as products and teams evolve.",
                },
              ].map((item) => (
                <article className="capability-card" key={item.n}>
                  <span>{item.n} / CAPABILITY</span>
                  <h2>{item.title}</h2>
                  <p>{item.text}</p>
                </article>
              ))}
            </div>
            <p className="muted-small portfolio-note">
              No client names, project outcomes or performance figures are shown
              here because no verified case studies are available in the current
              system.
            </p>
            <Button onClick={() => navigate("project-request")}>
              Discuss a project ↗
            </Button>
          </>
        )}
        {page === "project-request" && (
          <>
            <p className="eyebrow">Project requests</p>
            <h1 className="page-title">
              Tell us what
              <br />
              <em>you’re planning.</em>
            </h1>
            <p className="page-lead">
              Share a short brief and our team can follow up. Project requests
              are submitted from a verified client workspace so you can track
              the conversation.
            </p>
            <div className="request-entry">
              <span className="request-entry-icon">✳</span>
              <div>
                <h2>
                  {user?.role === "CLIENT"
                    ? "Continue in your workspace"
                    : "A secure client workspace"}
                </h2>
                <p>
                  {user?.role === "CLIENT"
                    ? "Your project request form is ready in the Requests section."
                    : "Create or sign in to a client account to submit and track a project request."}
                </p>
              </div>
              <Button
                onClick={() =>
                  user?.role === "CLIENT"
                    ? navigate("dashboard")
                    : navigate(user ? "login" : "register")
                }
              >
                {user?.role === "CLIENT"
                  ? "Open my requests ↗"
                  : user
                    ? "Sign in to continue ↗"
                    : "Create client account ↗"}
              </Button>
            </div>
          </>
        )}
        {page === "contact" && (
          <>
            <p className="eyebrow">Say hello</p>
            <h1 className="page-title">
              Let’s talk about
              <br />
              <em>what’s possible.</em>
            </h1>
            <p className="page-lead">
              Tell us a little about what you’re building. We’ll help you find a
              clear next step.
            </p>
            <Button onClick={() => navigate("register")}>
              Share your project ↗
            </Button>
            <p className="contact-email">
              Create a client account to send your project request.
            </p>
          </>
        )}
        {page === "approach" && (
          <>
            <p className="eyebrow">Our approach</p>
            <h1 className="page-title">
              Clear thinking.
              <br />
              <em>Careful making.</em>
            </h1>
            <div className="approach-grid">
              <article>
                <span>01 / Understand</span>
                <h2>Start with the why.</h2>
                <p>
                  We learn about your audience, your business and the change you
                  want to make.
                </p>
              </article>
              <article>
                <span>02 / Make</span>
                <h2>Build with intent.</h2>
                <p>
                  Strategy, design and engineering stay connected from the first
                  sketch to launch.
                </p>
              </article>
              <article>
                <span>03 / Improve</span>
                <h2>Keep moving forward.</h2>
                <p>
                  We listen, learn and help your digital presence keep growing.
                </p>
              </article>
            </div>
            <Button onClick={() => navigate("register")}>
              Tell us what you’re planning ↗
            </Button>
          </>
        )}
      </main>
      <Footer navigate={navigate} />
    </>
  );
}

function Footer({ navigate }) {
  return (
    <footer className="site-footer">
      <Brand onClick={() => navigate("home")} />
      <span>Thoughtful digital work, built to grow.</span>
      <span>© {new Date().getFullYear()} GrowWebAgency</span>
    </footer>
  );
}

function AuthPage({ mode, navigate, authenticated }) {
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    token: "",
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const titles = {
    login: "Welcome back.",
    register: "Let’s get started.",
    verify: "Verify your email.",
    forgot: "Reset your password.",
    reset: "Choose a new password.",
  };
  function change(e) {
    setForm((current) => ({ ...current, [e.target.name]: e.target.value }));
  }
  async function submit(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (mode === "login") {
        await api("/auth/login", {
          method: "POST",
          body: { email: form.email, password: form.password },
        });
        const data = await api("/auth/me");
        authenticated(data.user);
      }
      if (mode === "register") {
        await api("/auth/register", {
          method: "POST",
          body: {
            firstName: form.firstName,
            lastName: form.lastName,
            email: form.email,
            password: form.password,
          },
        });
        setMessage(
          "Your account request is in. Check your email for a verification link or token, then verify your address to sign in.",
        );
      }
      if (mode === "verify") {
        await api("/auth/verify-email", {
          method: "POST",
          body: { token: form.token },
        });
        setMessage("Email verified. You can sign in to your workspace.");
      }
      if (mode === "forgot") {
        await api("/auth/password-reset/request", {
          method: "POST",
          body: { email: form.email },
        });
        setMessage(
          "If an account exists, password reset instructions have been sent.",
        );
      }
      if (mode === "reset") {
        await api("/auth/password-reset", {
          method: "POST",
          body: { token: form.token, password: form.password },
        });
        setMessage("Password reset. You can now sign in.");
      }
    } catch (e2) {
      if (
        mode === "register" &&
        (e2.status === 409 ||
          [
            "ACCOUNT_ALREADY_EXISTS",
            "EMAIL_ALREADY_EXISTS",
            "DUPLICATE_EMAIL",
          ].includes(e2.code))
      ) {
        setError("That account already exists in the database.");
      } else {
        setError(
          e2.message ||
            (mode === "register"
              ? "Unable to create account"
              : "Request could not be completed."),
        );
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <aside className="auth-aside">
        <p className="eyebrow">GrowWebAgency workspace</p>
        <h2>Good work starts with a good conversation.</h2>
        <p>Keep your projects, updates and next steps in one place.</p>
        <span className="aside-g">G</span>
      </aside>
      <section className="auth-panel">
        <button className="back-link" onClick={() => navigate("home")}>
          ← Back to the site
        </button>
        <p className="eyebrow">
          {mode === "register" ? "Create a client account" : "Your workspace"}
        </p>
        <h1>{titles[mode]}</h1>
        <Notice error>{error}</Notice>
        <Notice>{message}</Notice>
        <form className="form-stack" onSubmit={submit}>
          {mode === "register" && (
            <div className="form-pair">
              <label>
                First name
                <input
                  name="firstName"
                  value={form.firstName}
                  onChange={change}
                  autoComplete="given-name"
                  required
                />
              </label>
              <label>
                Last name
                <input
                  name="lastName"
                  value={form.lastName}
                  onChange={change}
                  autoComplete="family-name"
                  required
                />
              </label>
            </div>
          )}
          {["login", "register", "forgot"].includes(mode) && (
            <label>
              Email address
              <input
                name="email"
                type="email"
                value={form.email}
                onChange={change}
                autoComplete="email"
                required
              />
            </label>
          )}
          {["verify", "reset"].includes(mode) && (
            <label>
              {mode === "verify" ? "Verification token" : "Reset token"}
              <input
                name="token"
                value={form.token}
                onChange={change}
                required
              />
            </label>
          )}
          {["login", "register", "reset"].includes(mode) && (
            <label>
              {mode === "reset" ? "New password" : "Password"}
              <input
                name="password"
                type="password"
                value={form.password}
                onChange={change}
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                minLength={mode === "login" ? undefined : 12}
                required
              />
              {mode !== "login" && <small>Use 12–128 characters.</small>}
            </label>
          )}
          <Button type="submit" disabled={busy}>
            {busy
              ? "Please wait…"
              : {
                  login: "Sign in",
                  register: "Create account",
                  verify: "Verify email",
                  forgot: "Send reset instructions",
                  reset: "Reset password",
                }[mode]}
          </Button>
        </form>
        <div className="auth-links">
          {mode === "login" ? (
            <>
              <button onClick={() => navigate("register")}>
                Create an account
              </button>
              <button onClick={() => navigate("forgot")}>
                Forgot password?
              </button>
              <button onClick={() => navigate("verify")}>Verify email</button>
            </>
          ) : (
            <button onClick={() => navigate("login")}>Back to sign in</button>
          )}
        </div>
      </section>
    </main>
  );
}

function DashboardShell({ user, active, setActive, logout, children }) {
  const nav =
    user.role === "CLIENT"
      ? ["overview", "projects", "requests", "billing", "account"]
      : user.role === "TEAM_MEMBER"
        ? ["overview", "projects", "account"]
        : [
            "overview",
            "projects",
            "requests",
            "team",
            "users",
            "billing",
            "account",
          ];
  return (
    <div className="workspace">
      <aside className="sidebar">
        <Brand onClick={() => setActive("overview")} />
        <div className="sidebar-label">
          {user.role.replace("_", " ")} WORKSPACE
        </div>
        <nav className="side-nav" aria-label="Workspace navigation">
          {nav.map((item) => (
            <button
              key={item}
              className={active === item ? "active" : ""}
              aria-current={active === item ? "page" : undefined}
              onClick={() => setActive(item)}
            >
              <span aria-hidden="true">
                {
                  {
                    overview: "◫",
                    projects: "▤",
                    requests: "✳",
                    billing: "＄",
                    team: "◎",
                    users: "♙",
                  }[item]
                }
              </span>
              {item === "users"
                ? "Users & Roles"
                : item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </nav>
        <button
          className="mobile-signout-button"
          onClick={logout}
          type="button"
          aria-label="Sign out"
        >
          Log out
        </button>
        <div className="sidebar-bottom">
          <div className="user-card">
            <span className="user-initials">
              {(user.name?.firstName?.[0] || "U") +
                (user.name?.lastName?.[0] || "")}
            </span>
            <span>
              <b>
                {user.name?.firstName} {user.name?.lastName}
              </b>
              <small>{user.email}</small>
            </span>
          </div>
          <button className="signout-button" onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="workspace-top">
          <span>
            <b>GROW WEB AGENCY</b> /{" "}
            {active === "users" ? "Users & Roles" : active}
          </span>
          <span>
            {new Date().toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}
          </span>
        </header>
        {children}
      </div>
    </div>
  );
}

function Metric({ label, value, note }) {
  return (
    <article className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}
function Title({ eyebrow = "Workspace", title, action }) {
  return (
    <div className="section-title">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
      </div>
      {action}
    </div>
  );
}
function Empty({ title, text }) {
  return (
    <div className="empty-state">
      <span>✳</span>
      <b>{title}</b>
      <p>{text}</p>
    </div>
  );
}
function Badge({ value = "—" }) {
  return (
    <span
      className={
        "status-badge status-" +
        String(value).toLowerCase().replaceAll("_", "-")
      }
    >
      {String(value).replaceAll("_", " ")}
    </span>
  );
}
function idOf(value) {
  return value?.id || value?._id || "";
}

function Projects({ items }) {
  return items.length ? (
    <div className="project-grid">
      {items.map((item) => (
        <article className="project-card" key={item._id}>
          <div className="project-card-top">
            <span className="project-glyph">↗</span>
            <Badge value={item.status} />
          </div>
          <h3>{item.name}</h3>
          <p>{item.description}</p>
          {item.targetDate && (
            <small>
              Target · {new Date(item.targetDate).toLocaleDateString()}
            </small>
          )}
        </article>
      ))}
    </div>
  ) : (
    <Empty
      title="No projects to show"
      text="Projects appear here when they are created or assigned."
    />
  );
}
function Quotes({ quotes, onAction, admin = false }) {
  return quotes.length ? (
    <div className="data-table">
      {quotes.map((q) => (
        <div className="table-row" key={q._id}>
          <span>
            <b>{q.items?.[0]?.description || "Project quotation"}</b>
            <small>
              {q.items?.length || 0} items ·{" "}
              {new Date(q.createdAt).toLocaleDateString()}
            </small>
          </span>
          <span>
            <b>{money(q.total)}</b>
          </span>
          <span>
            <Badge value={q.status} />
          </span>
          <span>
            {admin && q.status === "DRAFT" ? (
              <Button onClick={() => onAction(q)}>Send to client</Button>
            ) : !admin && q.status === "SENT" ? (
              <div className="row-actions">
                <Button onClick={() => onAction(q, "accept")}>Accept</Button>
                <Button secondary onClick={() => onAction(q, "decline")}>
                  Decline
                </Button>
              </div>
            ) : null}
          </span>
        </div>
      ))}
    </div>
  ) : (
    <Empty
      title="No quotations yet"
      text="Quotations will appear here when they are ready."
    />
  );
}
function money(value = 0) {
  return Number(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
function Invoices({ invoices }) {
  return invoices.length ? (
    <div className="data-table">
      {invoices.map((i) => (
        <div className="table-row" key={i._id}>
          <span>
            <b>Invoice {String(i._id).slice(-6).toUpperCase()}</b>
            <small>
              {new Date(i.createdAt).toLocaleDateString()}
              {i.dueDate
                ? " · Due " + new Date(i.dueDate).toLocaleDateString()
                : ""}
            </small>
          </span>
          <span>
            {money(i.amountPaid)} paid ·{" "}
            {money(Math.max(0, i.total - i.amountPaid))} remaining
          </span>
          <span>
            <Badge value={i.status} />
          </span>
        </div>
      ))}
    </div>
  ) : (
    <Empty title="No invoices yet" text="Issued invoices will appear here." />
  );
}
function Requests({ items }) {
  return items.length ? (
    <div className="request-list">
      {items.map((r) => (
        <article key={r._id}>
          <div>
            <h3>{r.title}</h3>
            <p>{r.description}</p>
          </div>
          <Badge value={r.status} />
          <small>{new Date(r.createdAt).toLocaleDateString()}</small>
        </article>
      ))}
    </div>
  ) : (
    <Empty
      title="Your next idea starts here"
      text="Share a project request and the team will follow up."
    />
  );
}
function Leads({ items, onReview }) {
  return items.length ? (
    <div className="data-table">
      {items.map((lead) => (
        <div className="table-row" key={lead._id}>
          <span>
            <b>{lead.title}</b>
            <small>{lead.description}</small>
            {lead.internalNotes && (
              <small className="admin-note">
                Admin note: {lead.internalNotes}
              </small>
            )}
          </span>
          <span>{lead.requestedBy?.email || "Client request"}</span>
          <span>
            <Badge value={lead.status} />
          </span>
          <span className="row-actions">
            <Button secondary onClick={() => onReview(lead, "CONTACTED")}>
              Contacted
            </Button>
            <Button onClick={() => onReview(lead, "QUALIFIED")}>Qualify</Button>
            <Button secondary onClick={() => onReview(lead, "DECLINED")}>
              Decline
            </Button>
          </span>
        </div>
      ))}
    </div>
  ) : (
    <Empty
      title="No project requests"
      text="New client requests will show here."
    />
  );
}

function AccountPanel({ user, onUser, onSessionEnd }) {
  const [form, setForm] = useState({
    firstName: user.name?.firstName || "",
    lastName: user.name?.lastName || "",
    phone: user.phone || "",
  });
  const [password, setPassword] = useState({
    currentPassword: "",
    newPassword: "",
  });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function saveProfile(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await api("/users/me", { method: "PATCH", body: form });
      onUser(data.user);
      setNotice("Profile updated.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function changePassword(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/auth/change-password", { method: "POST", body: password });
      onSessionEnd();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function logoutAll() {
    setBusy(true);
    setError("");
    try {
      await api("/auth/logout-all", { method: "POST" });
      onSessionEnd();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="dashboard-section">
      <Title title="Profile and security" />
      <Notice error>{error}</Notice>
      <Notice>{notice}</Notice>
      <div className="account-grid">
        <form className="request-form" onSubmit={saveProfile}>
          <h3>Profile</h3>
          <label>
            First name
            <input
              value={form.firstName}
              onChange={(e) => setForm({ ...form, firstName: e.target.value })}
              maxLength="100"
              required
            />
          </label>
          <label>
            Last name
            <input
              value={form.lastName}
              onChange={(e) => setForm({ ...form, lastName: e.target.value })}
              maxLength="100"
              required
            />
          </label>
          <label>
            Email address
            <input value={user.email} disabled />
            <small>Email changes are not available here.</small>
          </label>
          <label>
            Phone (optional)
            <input
              value={form.phone || ""}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </label>
          <Button type="submit" disabled={busy}>
            Save profile
          </Button>
        </form>
        <div className="account-security">
          <form className="request-form" onSubmit={changePassword}>
            <h3>Change password</h3>
            <label>
              Current password
              <input
                type="password"
                autoComplete="current-password"
                value={password.currentPassword}
                onChange={(e) =>
                  setPassword({ ...password, currentPassword: e.target.value })
                }
                required
              />
            </label>
            <label>
              New password
              <input
                type="password"
                autoComplete="new-password"
                minLength="12"
                maxLength="128"
                value={password.newPassword}
                onChange={(e) =>
                  setPassword({ ...password, newPassword: e.target.value })
                }
                required
              />
              <small>
                Use 12–128 characters. You will need to sign in again.
              </small>
            </label>
            <Button type="submit" disabled={busy}>
              Update password
            </Button>
          </form>
          <article className="session-card">
            <h3>Sessions</h3>
            <p>
              Signing out all sessions revokes this session too. Active session
              details are not currently listed.
            </p>
            <Button secondary onClick={logoutAll} disabled={busy}>
              Sign out all sessions
            </Button>
            <button className="signout-button" onClick={onSessionEnd}>
              Sign out here
            </button>
          </article>
        </div>
      </div>
    </section>
  );
}

function ClientDashboard({ user, logout, onUser }) {
  const [active, setActive] = useState("overview");
  const [data, setData] = useState({
    projects: [],
    requests: [],
    quotes: [],
    invoices: [],
  });
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const load = useCallback(async () => {
    const results = await Promise.allSettled([
      api("/projects/mine"),
      api("/project-requests/mine"),
      api("/quotations"),
      api("/invoices"),
    ]);
    setData({
      projects:
        results[0].status === "fulfilled"
          ? results[0].value.projects || []
          : [],
      requests:
        results[1].status === "fulfilled" ? results[1].value.leads || [] : [],
      quotes:
        results[2].status === "fulfilled"
          ? results[2].value.quotations || []
          : [],
      invoices:
        results[3].status === "fulfilled"
          ? results[3].value.invoices || []
          : [],
    });
    const failed = results.find((r) => r.status === "rejected");
    setError(failed?.reason.message || "");
  }, []);
  useEffect(() => {
    load();
  }, [load, refresh]);
  async function createRequest(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api("/project-requests", {
        method: "POST",
        body: {
          title: f.get("title"),
          description: f.get("description"),
          ...(f.get("budget") ? { budget: Number(f.get("budget")) } : {}),
        },
      });
      setFormOpen(false);
      setRefresh((n) => n + 1);
    } catch (e2) {
      setError(e2.message);
    }
  }
  async function quoteAction(q, action) {
    try {
      await api("/quotations/" + q._id + "/" + action, { method: "POST" });
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <DashboardShell
      user={user}
      active={active}
      setActive={setActive}
      logout={logout}
    >
      <main className="dashboard-content">
        <div className="dashboard-heading">
          <div>
            <p className="eyebrow">Client workspace</p>
            <h1>Good to see you, {user.name?.firstName}.</h1>
            <p>Here’s what’s moving across your work.</p>
          </div>
          <Button
            onClick={() => {
              setActive("requests");
              setFormOpen(true);
            }}
          >
            + New project request
          </Button>
        </div>
        <Notice error>{error}</Notice>
        {active === "overview" && (
          <>
            <div className="metrics-grid">
              <Metric
                label="Active projects"
                value={data.projects.length}
                note="Your current engagements"
              />
              <Metric
                label="Project requests"
                value={data.requests.length}
                note="Ideas shared with our team"
              />
              <Metric
                label="Quotes to review"
                value={data.quotes.filter((q) => q.status === "SENT").length}
                note="Waiting for your response"
              />
              <Metric
                label="Invoices"
                value={data.invoices.length}
                note="Billing documents"
              />
            </div>
            <section className="dashboard-section">
              <Title
                title="Your projects"
                action={
                  <button
                    className="text-button"
                    onClick={() => setActive("projects")}
                  >
                    See all ↗
                  </button>
                }
              />
              <Projects items={data.projects} />
            </section>
            <section className="dashboard-section">
              <Title
                title="Quotes to review"
                action={
                  <button
                    className="text-button"
                    onClick={() => setActive("billing")}
                  >
                    View billing ↗
                  </button>
                }
              />
              <Quotes
                quotes={data.quotes
                  .filter((q) => q.status === "SENT")
                  .slice(0, 3)}
                onAction={quoteAction}
              />
            </section>
          </>
        )}
        {active === "projects" && (
          <section className="dashboard-section">
            <Title title="Your projects" />
            {data.projects.length ? (
              <div className="workspace-projects">
                {data.projects.map((project) => (
                  <ProjectWork
                    key={project._id}
                    project={project}
                    user={user}
                    readOnly
                  />
                ))}
              </div>
            ) : (
              <Empty
                title="No projects to show"
                text="Your projects will appear here when they are ready."
              />
            )}
          </section>
        )}
        {active === "requests" && (
          <section className="dashboard-section">
            <Title
              title="Your requests"
              action={
                <Button secondary onClick={() => setFormOpen((x) => !x)}>
                  {formOpen ? "Close" : "+ New request"}
                </Button>
              }
            />
            {formOpen && (
              <form className="request-form" onSubmit={createRequest}>
                <label>
                  Project title
                  <input name="title" maxLength="160" required />
                </label>
                <label>
                  What are you looking to build?
                  <textarea
                    name="description"
                    rows="4"
                    maxLength="5000"
                    required
                  />
                </label>
                <label>
                  Estimated budget (optional)
                  <input name="budget" type="number" min="0" />
                </label>
                <Button type="submit">Send request</Button>
              </form>
            )}
            <Requests items={data.requests} />
          </section>
        )}
        {active === "billing" && (
          <>
            <section className="dashboard-section">
              <Title title="Quotations" />
              <Quotes quotes={data.quotes} onAction={quoteAction} />
            </section>
            <section className="dashboard-section">
              <Title title="Invoices" />
              <Invoices invoices={data.invoices} />
              <p className="muted-small">
                Online checkout is not available yet. Contact the agency about
                an invoice; received payments are recorded by an administrator.
              </p>
            </section>
          </>
        )}
        {active === "account" && (
          <AccountPanel user={user} onUser={onUser} onSessionEnd={logout} />
        )}
      </main>
    </DashboardShell>
  );
}

function ProjectWork({
  project,
  user,
  readOnly = false,
  onUpdate,
  reloadToken,
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ milestones: [], messages: [], files: [] });
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const rows = await Promise.allSettled([
      api("/projects/" + project._id + "/milestones"),
      api("/projects/" + project._id + "/messages"),
      api("/projects/" + project._id + "/files"),
    ]);
    setData({
      milestones:
        rows[0].status === "fulfilled" ? rows[0].value.milestones || [] : [],
      messages:
        rows[1].status === "fulfilled" ? rows[1].value.messages || [] : [],
      files: rows[2].status === "fulfilled" ? rows[2].value.files || [] : [],
    });
  }, [project._id]);
  useEffect(() => {
    load();
  }, [load, reloadToken]);
  async function progress(m, value) {
    try {
      await api("/projects/milestones/" + m._id + "/progress", {
        method: "PATCH",
        body: { progress: Number(value) },
      });
      await load();
      onUpdate?.();
    } catch (e) {
      setError(e.message);
    }
  }
  async function send(e) {
    e.preventDefault();
    try {
      await api("/projects/" + project._id + "/messages", {
        method: "POST",
        body: { body: text },
      });
      setText("");
      await load();
    } catch (e2) {
      setError(e2.message);
    }
  }
  return (
    <article className="project-work">
      <button className="project-expand" onClick={() => setOpen((v) => !v)}>
        <span>
          <small>{project.status?.replaceAll("_", " ")}</small>
          <b>{project.name}</b>
          <span>{project.description}</span>
        </span>
        <strong>{open ? "−" : "+"}</strong>
      </button>
      {open && (
        <div className="work-detail">
          <Notice error>{error}</Notice>
          <div className="detail-grid">
            <section>
              <h3>Milestones</h3>
              {data.milestones.map((m) => (
                <div className="milestone" key={m._id}>
                  <span>{m.title}</span>
                  {readOnly ? (
                    <span className="progress-label">
                      {m.status?.replaceAll("_", " ")} · {m.progress}%
                    </span>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        progress(m, e.currentTarget.elements.progress.value);
                      }}
                    >
                      <label>
                        <input
                          name="progress"
                          type="number"
                          min="0"
                          max="100"
                          defaultValue={m.progress}
                          aria-label={"Progress " + m.title}
                        />
                        <span>%</span>
                      </label>
                      <button className="save-progress" type="submit">
                        Save
                      </button>
                    </form>
                  )}
                </div>
              ))}
              {!data.milestones.length && <small>No milestones added.</small>}
            </section>
            <section>
              <h3>Project files</h3>
              {data.files.map((file) => (
                <div className="file-line" key={file._id}>
                  <span>{file.name}</span>
                  <small>
                    {Math.ceil(file.size / 1024)} KB · {file.mimeType}
                  </small>
                </div>
              ))}
              {!data.files.length && <small>No files shared yet.</small>}
              <p className="muted-small">
                Downloads will be available once file storage is connected.
              </p>
            </section>
          </div>
          <section className="message-panel">
            <h3>Project messages</h3>
            <div className="message-list">
              {data.messages.map((m) => (
                <p key={m._id}>
                  <b>
                    {String(m.author) === String(idOf(user))
                      ? "You"
                      : "Project member"}
                  </b>
                  <span>{m.body}</span>
                </p>
              ))}
              {!data.messages.length && <small>Start the conversation.</small>}
            </div>
            <form onSubmit={send}>
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write an update…"
                maxLength="5000"
                required
              />
              <Button type="submit">Send</Button>
            </form>
          </section>
        </div>
      )}
    </article>
  );
}

function TeamDashboard({ user, logout, onUser }) {
  const [active, setActive] = useState("overview");
  const [projects, setProjects] = useState([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const d = await api("/projects/assigned");
      setProjects(d.projects || []);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <DashboardShell
      user={user}
      active={active}
      setActive={setActive}
      logout={logout}
    >
      <main className="dashboard-content">
        <div className="dashboard-heading">
          <div>
            <p className="eyebrow">Team workspace</p>
            <h1>Your work, in one place.</h1>
            <p>Assigned projects and the latest updates.</p>
          </div>
        </div>
        <Notice error>{error}</Notice>
        {active === "overview" && (
          <div className="metrics-grid">
            <Metric
              label="Assigned projects"
              value={projects.length}
              note="Projects on your plate"
            />
            <Metric
              label="Agency role"
              value={user.teamRole?.replaceAll("_", " ") || "Team member"}
              note="Your team profile"
            />
            <Metric label="Account" value="Active" note="Workspace access" />
          </div>
        )}
        {active === "projects" && (
          <section className="dashboard-section">
            <Title title="Assigned projects" />
            {projects.length ? (
              <div className="workspace-projects">
                {projects.map((p) => (
                  <ProjectWork
                    key={p._id}
                    project={p}
                    user={user}
                    onUpdate={load}
                  />
                ))}
              </div>
            ) : (
              <Empty
                title="No projects assigned yet"
                text="Assigned projects will appear here."
              />
            )}
          </section>
        )}
        {active === "account" && (
          <AccountPanel user={user} onUser={onUser} onSessionEnd={logout} />
        )}
      </main>
    </DashboardShell>
  );
}

function AdminProjectControls({ project, team, onRefresh }) {
  const [assignments, setAssignments] = useState([]);
  const [milestoneOrder, setMilestoneOrder] = useState(1);
  const [status, setStatus] = useState(project.status);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const [assignmentResult, milestoneResult] = await Promise.all([
        api("/projects/" + project._id + "/assignments"),
        api("/projects/" + project._id + "/milestones"),
      ]);
      setAssignments(assignmentResult.assignments || []);
      setMilestoneOrder(
        Math.max(
          0,
          ...(milestoneResult.milestones || []).map((item) => item.order),
        ) + 1,
      );
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [project._id]);
  useEffect(() => {
    load();
  }, [load]);
  async function toggle(member, assigned) {
    const memberId = idOf(member);
    try {
      if (assigned)
        await api("/projects/" + project._id + "/assignments/" + memberId, {
          method: "DELETE",
        });
      else
        await api("/projects/" + project._id + "/assignments", {
          method: "POST",
          body: { teamMember: memberId },
        });
      await load();
      onRefresh();
    } catch (e) {
      setError(e.message);
    }
  }
  async function updateStatus(event) {
    event.preventDefault();
    try {
      const result = await api("/projects/" + project._id, {
        method: "PATCH",
        body: { status },
      });
      setStatus(result.project.status);
      onRefresh();
    } catch (e) {
      setError(e.message);
    }
  }
  async function addMilestone(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api("/projects/" + project._id + "/milestones", {
        method: "POST",
        body: {
          title: form.get("title"),
          order: Number(form.get("order")),
          ...(form.get("dueDate") ? { dueDate: form.get("dueDate") } : {}),
        },
      });
      formElement.reset();
      await load();
      onRefresh();
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <section className="admin-project-controls">
      <Notice error>{error}</Notice>
      <form className="inline-form" onSubmit={updateStatus}>
        <label>
          Status
          <select
            name="status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option>PLANNING</option>
            <option>ACTIVE</option>
            <option>ON_HOLD</option>
            <option>COMPLETED</option>
            <option>CANCELLED</option>
          </select>
        </label>
        <Button secondary type="submit">
          Update project
        </Button>
      </form>
      <form className="inline-form" onSubmit={addMilestone}>
        <label>
          New milestone
          <input
            name="title"
            maxLength="160"
            placeholder="Milestone name"
            required
          />
        </label>
        <label>
          Order
          <input
            name="order"
            type="number"
            min="1"
            value={milestoneOrder}
            onChange={(event) => setMilestoneOrder(Number(event.target.value))}
            required
          />
        </label>
        <label>
          Due date
          <input name="dueDate" type="date" />
        </label>
        <Button type="submit">Add milestone</Button>
      </form>
      <div className="assignment-list">
        <b>Assigned team</b>
        {team
          .filter((member) => member.status === "ACTIVE")
          .map((member) => {
            const memberId = idOf(member);
            const assigned = assignments.some(
              (a) => String(a.teamMember?._id || a.teamMember) === memberId,
            );
            return (
              <label key={memberId}>
                <input
                  type="checkbox"
                  checked={assigned}
                  onChange={() => toggle(member, assigned)}
                />
                {member.name?.firstName} {member.name?.lastName} ·{" "}
                {member.teamRole?.replaceAll("_", " ")}
              </label>
            );
          })}
        {!team.some((member) => member.status === "ACTIVE") && (
          <small>No active team members available.</small>
        )}
      </div>
    </section>
  );
}

function AdminProjectsPanel({
  projects,
  clients,
  team,
  user,
  onRefresh,
  reloadToken,
  error,
  setError,
}) {
  async function create(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api("/projects", {
        method: "POST",
        body: {
          client: form.get("client"),
          name: form.get("name"),
          description: form.get("description"),
          status: "PLANNING",
        },
      });
      formElement.reset();
      onRefresh();
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <section className="dashboard-section">
      <Title title="Projects and assignments" />
      <form className="request-form" onSubmit={create}>
        <h3>Create project</h3>
        <label>
          Client
          <select name="client" required defaultValue="">
            <option value="" disabled>
              Select a client
            </option>
            {clients
              .filter((client) => client.status === "ACTIVE")
              .map((client) => (
                <option key={idOf(client)} value={idOf(client)}>
                  {client.name?.firstName} {client.name?.lastName} ·{" "}
                  {client.email}
                </option>
              ))}
          </select>
        </label>
        <label>
          Project name
          <input name="name" maxLength="160" required />
        </label>
        <label>
          Description
          <textarea name="description" rows="3" maxLength="5000" required />
        </label>
        <Button
          type="submit"
          disabled={!clients.some((client) => client.status === "ACTIVE")}
        >
          Create project
        </Button>
        {!clients.length && <small>Client records could not be loaded.</small>}
      </form>
      <Notice error>{error}</Notice>
      {projects.length ? (
        <div className="workspace-projects">
          {projects.map((project) => (
            <article className="admin-project" key={project._id}>
              <ProjectWork
                project={project}
                user={user}
                reloadToken={reloadToken}
              />
              <AdminProjectControls
                project={project}
                team={team}
                onRefresh={onRefresh}
              />
            </article>
          ))}
        </div>
      ) : (
        <Empty
          title="No projects"
          text="Create a project after selecting its client."
        />
      )}
    </section>
  );
}

function AdminBillingPanel({ projects, invoices, onRefresh, setError }) {
  async function createBilling(event, kind) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const projectId = form.get("project");
    const body = {
      items: [
        {
          description: form.get("description"),
          quantity: Number(form.get("quantity")),
          unitPrice: Number(form.get("unitPrice")),
        },
      ],
      tax: Number(form.get("tax") || 0),
      ...(form.get("dueDate") ? { dueDate: form.get("dueDate") } : {}),
    };
    try {
      await api(
        "/projects/" +
          projectId +
          (kind === "quotation" ? "/quotations" : "/invoices"),
        { method: "POST", body },
      );
      formElement.reset();
      onRefresh();
    } catch (e) {
      setError(e.message);
    }
  }
  async function recordPayment(event, invoice) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api("/invoices/" + invoice._id + "/payments", {
        method: "POST",
        body: {
          amount: Number(form.get("amount")),
          provider: form.get("provider"),
          reference: form.get("reference"),
        },
      });
      formElement.reset();
      onRefresh();
    } catch (e) {
      setError(e.message);
    }
  }
  function billingForm(kind) {
    return (
      <form
        className="request-form"
        key={kind}
        onSubmit={(event) => createBilling(event, kind)}
      >
        <h3>Create {kind}</h3>
        <label>
          Project
          <select name="project" required defaultValue="">
            <option value="" disabled>
              Select a project
            </option>
            {projects.map((project) => (
              <option key={project._id} value={project._id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Line item
          <input name="description" maxLength="240" required />
        </label>
        <div className="form-pair">
          <label>
            Quantity
            <input
              name="quantity"
              type="number"
              min="0.01"
              step="0.01"
              defaultValue="1"
              required
            />
          </label>
          <label>
            Unit price
            <input
              name="unitPrice"
              type="number"
              min="0"
              step="0.01"
              required
            />
          </label>
        </div>
        <label>
          Tax amount
          <input
            name="tax"
            type="number"
            min="0"
            step="0.01"
            defaultValue="0"
          />
        </label>
        <label>
          Due date (optional)
          <input name="dueDate" type="date" />
        </label>
        <Button type="submit" disabled={!projects.length}>
          Create {kind}
        </Button>
      </form>
    );
  }
  return (
    <>
      <section className="dashboard-section">
        <Title title="Create billing records" />
        <div className="account-grid">
          {billingForm("quotation")}
          {billingForm("invoice")}
        </div>
      </section>
      <section className="dashboard-section">
        <Title title="Record received payments" />
        <p className="muted-small">
          This records a payment already received. Online checkout and
          payment-provider processing are not implemented.
        </p>
        {invoices
          .filter((invoice) =>
            ["ISSUED", "PARTIALLY_PAID"].includes(invoice.status),
          )
          .map((invoice) => (
            <form
              className="payment-record"
              key={invoice._id}
              onSubmit={(event) => recordPayment(event, invoice)}
            >
              <b>
                Invoice {String(invoice._id).slice(-6).toUpperCase()} ·{" "}
                {money(invoice.total - invoice.amountPaid)} due
              </b>
              <label>
                Amount
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  max={(invoice.total - invoice.amountPaid).toFixed(2)}
                  step="0.01"
                  required
                />
              </label>
              <label>
                Provider/reference type
                <input
                  name="provider"
                  maxLength="80"
                  placeholder="manual, bank transfer"
                  required
                />
              </label>
              <label>
                Reference
                <input name="reference" maxLength="160" required />
              </label>
              <Button type="submit">Record payment</Button>
            </form>
          ))}
        {!invoices.some((invoice) =>
          ["ISSUED", "PARTIALLY_PAID"].includes(invoice.status),
        ) && (
          <Empty
            title="No invoices awaiting payment"
            text="New issued invoices will appear here."
          />
        )}
      </section>
    </>
  );
}

function UserManagement({ users, currentUser, onRefresh, setError }) {
  const [drafts, setDrafts] = useState({});
  const teamRoles = [
    "WEB_DEVELOPER",
    "GRAPHIC_DESIGNER",
    "UI_UX_DESIGNER",
    "SEO_SPECIALIST",
  ];
  function draftFor(user) {
    return (
      drafts[idOf(user)] || {
        role: user.role,
        teamRole: user.teamRole || "",
        status: user.status,
      }
    );
  }
  function change(user, field, value) {
    setDrafts((state) => ({
      ...state,
      [idOf(user)]: { ...draftFor(user), [field]: value },
    }));
  }
  async function save(event, user) {
    event.preventDefault();
    const draft = draftFor(user);
    try {
      await api("/users/" + idOf(user) + "/role", {
        method: "PATCH",
        body: {
          role: draft.role,
          teamRole: draft.role === "TEAM_MEMBER" ? draft.teamRole : null,
          status: draft.status,
        },
      });
      onRefresh();
    } catch (error) {
      setError(error.message);
    }
  }
  async function remove(user) {
    if (
      !window.confirm(
        `Delete ${user.name?.firstName || user.email}? This is allowed only when no project or historical records reference the account.`,
      )
    )
      return;
    try {
      await api("/users/" + idOf(user), { method: "DELETE" });
      onRefresh();
    } catch (error) {
      setError(error.message);
    }
  }
  return (
    <section className="dashboard-section user-management">
      <Title title="Users & Roles" />
      <p className="muted-small">
        Manage account roles and status. Accounts linked to projects or
        historical records must be suspended instead of deleted.
      </p>
      {users.length ? (
        <div className="user-management-list">
          {users.map((user) => {
            const draft = draftFor(user);
            const self = idOf(user) === idOf(currentUser);
            return (
              <article className="user-management-row" key={idOf(user)}>
                <div className="user-management-identity">
                  <span className="user-initials">
                    {(user.name?.firstName?.[0] || "U") +
                      (user.name?.lastName?.[0] || "")}
                  </span>
                  <div>
                    <b>
                      {user.name?.firstName} {user.name?.lastName}
                    </b>
                    <small>{user.email}</small>
                    <div className="user-badges">
                      <Badge value={user.role} /> <Badge value={user.status} />
                    </div>
                  </div>
                </div>
                <form
                  className="user-role-form"
                  onSubmit={(event) => save(event, user)}
                >
                  <label>
                    Role
                    <select
                      value={draft.role}
                      onChange={(event) =>
                        change(user, "role", event.target.value)
                      }
                    >
                      <option value="CLIENT">CLIENT</option>
                      <option value="TEAM_MEMBER">TEAM_MEMBER</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </label>
                  {draft.role === "TEAM_MEMBER" && (
                    <label>
                      Team role
                      <select
                        required
                        value={draft.teamRole}
                        onChange={(event) =>
                          change(user, "teamRole", event.target.value)
                        }
                      >
                        <option value="">Choose role</option>
                        {teamRoles.map((role) => (
                          <option key={role} value={role}>
                            {role.replaceAll("_", " ")}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Status
                    <select
                      value={draft.status}
                      onChange={(event) =>
                        change(user, "status", event.target.value)
                      }
                    >
                      <option value="PENDING">PENDING</option>
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                      <option value="DEACTIVATED">DEACTIVATED</option>
                    </select>
                  </label>
                  <Button
                    type="submit"
                    disabled={
                      self &&
                      user.role === "ADMIN" &&
                      user.status === "ACTIVE" &&
                      (draft.role !== "ADMIN" || draft.status !== "ACTIVE")
                    }
                  >
                    Save access
                  </Button>
                </form>
                <Button
                  secondary
                  className="user-delete-button"
                  disabled={self}
                  onClick={() => remove(user)}
                >
                  {self ? "Current admin" : "Delete"}
                </Button>
              </article>
            );
          })}
        </div>
      ) : (
        <Empty
          title="No user accounts"
          text="Registered accounts will appear here."
        />
      )}
    </section>
  );
}

function AdminDashboard({ user, logout, onUser }) {
  const [active, setActive] = useState("overview");
  const [data, setData] = useState({
    projects: [],
    requests: [],
    team: [],
    clients: [],
    users: [],
    quotes: [],
    invoices: [],
  });
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const load = useCallback(async () => {
    const paths = [
      "/projects",
      "/project-requests",
      "/users/team",
      "/users/clients",
      "/quotations",
      "/invoices",
      "/users",
    ];
    const all = await Promise.allSettled(paths.map((path) => api(path)));
    setData({
      projects:
        all[0].status === "fulfilled" ? all[0].value.projects || [] : [],
      requests: all[1].status === "fulfilled" ? all[1].value.leads || [] : [],
      team: all[2].status === "fulfilled" ? all[2].value.users || [] : [],
      clients: all[3].status === "fulfilled" ? all[3].value.users || [] : [],
      quotes:
        all[4].status === "fulfilled" ? all[4].value.quotations || [] : [],
      invoices:
        all[5].status === "fulfilled" ? all[5].value.invoices || [] : [],
      users: all[6].status === "fulfilled" ? all[6].value.users || [] : [],
    });
    setError(all.find((r) => r.status === "rejected")?.reason.message || "");
  }, []);
  useEffect(() => {
    load();
  }, [load, refresh]);
  async function review(lead, status) {
    const note = window.prompt(
      "Admin-only internal note (leave blank to keep current):",
    );
    try {
      await api("/project-requests/" + lead._id, {
        method: "PATCH",
        body: { status, ...(note ? { internalNotes: note } : {}) },
      });
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  async function sendQuote(q) {
    try {
      await api("/quotations/" + q._id + "/send", { method: "PATCH" });
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  async function updateMember(member) {
    const status = member.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    try {
      await api("/users/team/" + idOf(member), {
        method: "PATCH",
        body: { teamRole: member.teamRole, status },
      });
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <DashboardShell
      user={user}
      active={active}
      setActive={setActive}
      logout={logout}
    >
      <main className="dashboard-content">
        <div className="dashboard-heading">
          <div>
            <p className="eyebrow">Agency overview</p>
            <h1>Welcome back, {user.name?.firstName}.</h1>
            <p>Projects, requests and team activity at a glance.</p>
          </div>
          <Button secondary onClick={() => setRefresh((n) => n + 1)}>
            ↻ Refresh
          </Button>
        </div>
        <Notice error>{error}</Notice>
        {active === "overview" && (
          <>
            <div className="metrics-grid">
              <Metric
                label="Projects"
                value={data.projects.length}
                note="Across all clients"
              />
              <Metric
                label="Open requests"
                value={
                  data.requests.filter((x) => x.status !== "DECLINED").length
                }
                note="Client project requests"
              />
              <Metric
                label="Team members"
                value={data.team.length}
                note="Agency workspace"
              />
              <Metric
                label="Quotations"
                value={data.quotes.length}
                note="Created and sent"
              />
            </div>
            <section className="dashboard-section">
              <Title
                title="Recent project requests"
                action={
                  <button
                    className="text-button"
                    onClick={() => setActive("requests")}
                  >
                    Review all ↗
                  </button>
                }
              />
              <Leads items={data.requests.slice(0, 5)} onReview={review} />
            </section>
          </>
        )}
        {active === "projects" && (
          <AdminProjectsPanel
            projects={data.projects}
            clients={data.clients}
            team={data.team}
            user={user}
            onRefresh={() => setRefresh((n) => n + 1)}
            reloadToken={refresh}
            error={error}
            setError={setError}
          />
        )}
        {active === "requests" && (
          <section className="dashboard-section">
            <Title title="Project requests" />
            <Leads items={data.requests} onReview={review} />
          </section>
        )}
        {active === "team" && (
          <section className="dashboard-section">
            <Title title="Team members" />
            {data.team.length ? (
              <div className="data-table">
                {data.team.map((m) => (
                  <div className="table-row" key={idOf(m)}>
                    <span>
                      <b>
                        {m.name?.firstName} {m.name?.lastName}
                      </b>
                    </span>
                    <span>{m.teamRole?.replaceAll("_", " ") || "—"}</span>
                    <span>
                      <Badge value={m.status} />
                    </span>
                    <span>{m.email}</span>
                    <span>
                      <Button secondary onClick={() => updateMember(m)}>
                        {m.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                      </Button>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <Empty
                title="No team members"
                text="Team accounts will appear here."
              />
            )}
          </section>
        )}
        {active === "users" && (
          <UserManagement
            users={data.users}
            currentUser={user}
            onRefresh={() => setRefresh((n) => n + 1)}
            setError={setError}
          />
        )}
        {active === "billing" && (
          <>
            <section className="dashboard-section">
              <Title title="Quotations" />
              <Quotes quotes={data.quotes} onAction={sendQuote} admin />
            </section>
            <section className="dashboard-section">
              <Title title="Invoices" />
              <Invoices invoices={data.invoices} />
            </section>
            <AdminBillingPanel
              projects={data.projects}
              invoices={data.invoices}
              onRefresh={() => setRefresh((n) => n + 1)}
              setError={setError}
            />
          </>
        )}
        {active === "account" && (
          <AccountPanel user={user} onUser={onUser} onSessionEnd={logout} />
        )}
      </main>
    </DashboardShell>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [view, setView] = useState(
    () => window.location.hash.slice(1) || "home",
  );
  const [error, setError] = useState("");
  useEffect(() => {
    api("/auth/me")
      .then((d) => setUser(d.user))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);
  useEffect(() => {
    const sync = () => setView(window.location.hash.slice(1) || "home");
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  function navigate(next) {
    window.history.pushState(null, "", "#" + next);
    setView(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      navigate("home");
    }
  }
  function dashboard() {
    if (checking)
      return (
        <main className="loading-view">
          <span className="spinner" />
          Loading workspace…
        </main>
      );
    if (!user)
      return (
        <AuthPage mode="login" navigate={navigate} authenticated={setUser} />
      );
    if (user.role === "CLIENT")
      return <ClientDashboard user={user} logout={logout} onUser={setUser} />;
    if (user.role === "TEAM_MEMBER")
      return <TeamDashboard user={user} logout={logout} onUser={setUser} />;
    if (user.role === "ADMIN")
      return <AdminDashboard user={user} logout={logout} onUser={setUser} />;
    return (
      <main className="content-page">
        <Notice error>
          {error || "This account has no supported workspace role."}
        </Notice>
      </main>
    );
  }
  if (view === "dashboard") return dashboard();
  const authViews = ["login", "register", "verify", "forgot", "reset"];
  return (
    <>
      <Header user={user} navigate={navigate} logout={logout} />
      {view === "home" ? (
        <Home navigate={navigate} />
      ) : authViews.includes(view) ? (
        <>
          <AuthPage
            mode={view}
            navigate={navigate}
            authenticated={(next) => {
              setUser(next);
              setError("");
              navigate("dashboard");
            }}
          />
          <Footer navigate={navigate} />
        </>
      ) : (
        <ContentPage page={view} navigate={navigate} user={user} />
      )}
    </>
  );
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
