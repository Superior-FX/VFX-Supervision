import { Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import logo from "../../logo/SuperiorFX_logo_003.jpg";
import { useClientNotesSync } from "../lib/clientNotesSync.js";
import { useActiveProject } from "../lib/projects.js";
import { useRole } from "../lib/role.js";
import { useTaskIdRepair } from "../lib/taskIdRepair.js";
import { confirmLeave } from "../lib/useLeaveGuard.js";
import UserBadge from "./UserBadge.jsx";
import { useLocalStorageState } from "../lib/useLocalStorageState.js";
import "./Layout.css";

const NAV_GROUPS = [
  {
    label: null,
    items: [{ to: "/dashboard", label: "Dashboard" }],
  },
  {
    label: "Pre-Production",
    // Locked: parked while the post / artist sections are being built.
    locked: true,
    items: [
      { to: "/breakdown", label: "Script Breakdown" },
      { to: "/script-reports", label: "Script Reports" },
    ],
  },
  {
    label: "Production",
    locked: true,
    items: [
      { to: "/capture", label: "On-Set Capture" },
      { to: "/capture-reports", label: "Capture Reports" },
    ],
  },
  {
    label: "Post-Production",
    items: [
      { to: "/post-reports", label: "Post Reports" },
      { to: "/review", label: "Review & Dailies" },
      { to: "/delivery", label: "Delivery" },
      { to: "/edit-viewer", label: "Edit Viewer" },
      { to: "/board", label: "Shot Board" },
      { to: "/client-review", label: "Client Review", permission: "manage_users" },
    ],
  },
  {
    label: "Artist Portal",
    items: [
      // Shot Tracking (/artist-assignments) is off the menu for now — its
      // page and route are kept, to be folded into the Dashboard later.
      { to: "/artist-report", label: "Artist Report" },
      { to: "/upload", label: "Upload Shot" },
      { to: "/artist-review", label: "Shot Viewer" },
    ],
  },
  {
    label: "Reference",
    items: [{ to: "/help", label: "Help & Reference" }],
  },
  {
    label: "Admin",
    permission: "manage_users",
    items: [{ to: "/team", label: "Team & Access" }],
  },
];

// The only pages an Artist-only account can open (Home sits outside Layout).
const ARTIST_ROUTES = ["/artist-report", "/upload", "/artist-review", "/help"];

export default function Layout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const activeProject = useActiveProject();
  // Which sidebar groups are expanded, by label. Remembered across visits;
  // the very first time, only the group holding the current page is open.
  const firstVisitGroup = NAV_GROUPS.find((g) => g.label && g.items.some((item) => pathname.startsWith(item.to)));
  const [openGroups, setOpenGroups] = useLocalStorageState(
    "vfx-supe-nav-open",
    firstVisitGroup ? { [firstVisitGroup.label]: true } : {}
  );
  const { can, isArtistOnly } = useRole();
  // Flags tasks the client left notes on (only these roles can read them).
  useClientNotesSync(activeProject, can("manage_users"));
  // Gives a fresh id to any task whose id another shot's task also has.
  useTaskIdRepair(activeProject, can("manage_users"));

  if (!activeProject) {
    return <Navigate to="/" replace />;
  }
  if (isArtistOnly && !ARTIST_ROUTES.some((r) => pathname.startsWith(r))) {
    return <Navigate to="/artist-report" replace />;
  }

  const visibleGroups = NAV_GROUPS.filter((g) =>
    isArtistOnly ? g.label === "Artist Portal" || g.label === "Reference" : !g.permission || can(g.permission)
  );

  return (
    <div className="shell">
      <aside className="shell-sidebar">
        <div className="shell-brand">
          <img className="shell-brand-mark" src={logo} alt="Superior-FX" />
          <span className="shell-brand-name">Superior-FX</span>
        </div>

        <div className="shell-project-block">
          <span className="shell-back-link" onClick={() => confirmLeave() && navigate("/")}>
            ← Projects
          </span>
          <div className="shell-project-pill" title={activeProject.name}>
            <span className="pill mono">{activeProject.showCode}</span>
            <span className="shell-project-name">{activeProject.name}</span>
          </div>
        </div>

        <nav className="shell-nav">
          <NavLink to="/" end className={({ isActive }) => `shell-nav-link${isActive ? " active" : ""}`}>
            Home
          </NavLink>
          {visibleGroups.map((group, i) => {
            const collapsible = Boolean(group.label);
            const isOpen = !collapsible || (!group.locked && Boolean(openGroups[group.label]));
            const holdsCurrentPage = group.items.some((item) => pathname.startsWith(item.to));
            return (
            <div className={`shell-nav-group${isOpen ? " is-open" : ""}`} key={group.label ?? `ungrouped-${i}`}>
              {collapsible && (
                <button
                  type="button"
                  className={`shell-nav-group-label${!isOpen && holdsCurrentPage ? " holds-current" : ""}${
                    group.locked ? " is-locked" : ""
                  }`}
                  aria-expanded={isOpen}
                  disabled={group.locked}
                  title={group.locked ? "Locked for now" : undefined}
                  onClick={() => setOpenGroups((prev) => ({ ...prev, [group.label]: !prev[group.label] }))}
                >
                  <span>{group.label}</span>
                  <span className="shell-nav-chevron">{group.locked ? "🔒" : isOpen ? "▾" : "▸"}</span>
                </button>
              )}
              {isOpen && group.items.filter((item) => !item.permission || can(item.permission)).map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) => `shell-nav-link${isActive ? " active" : ""}`}
                >
                  {item.label}
                </NavLink>
              ))}
            </div>
            );
          })}
        </nav>

        <div className="shell-footer">
          <UserBadge />
        </div>
      </aside>

      <main className="shell-main">
        <Outlet />
      </main>
    </div>
  );
}
