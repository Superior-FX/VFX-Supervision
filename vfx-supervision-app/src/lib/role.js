import { useAuth } from "./auth.jsx";

// What each role may do. Admin isn't listed — it passes every check,
// including any permission added later. The database enforces the same
// rules (supabase/migrations); this only decides what the UI shows.
const PERMISSIONS = {
  // Everything outside the Artist Portal: Dashboard, Post Reports, Review, Shot Board.
  studio: ["VFX Supervisor", "Comp Supervisor", "Producer", "Post-Supervisor"],
  // Create/delete projects, add tasks, assign artists, edit the roster, backups.
  manage_projects: ["VFX Supervisor", "Comp Supervisor", "Producer", "Post-Supervisor"],
  // Team page: invite people, set roles (never Admin), link to artists.
  manage_users: ["VFX Supervisor", "Comp Supervisor", "Producer", "Post-Supervisor"],
  // Final / Revise in Review & Dailies. Producers and Post-Supervisors can't.
  review_decide: ["VFX Supervisor", "Comp Supervisor"],
  // Unfinal: take a finaled task back to Pending. Everyone but Artists.
  unfinal: ["VFX Supervisor", "Comp Supervisor", "Producer", "Post-Supervisor"],
  footage_notes: ["VFX Supervisor", "Comp Supervisor", "Producer", "Post-Supervisor"],
  // Shot bid costs (from an imported VFX list). UI-only: the cost still
  // travels with the shot record, so anyone with database access can read it.
  view_costs: ["Producer", "Post-Supervisor"],
};

// Shown in the sidebar pill when someone holds several roles.
const ROLE_ORDER = ["Admin", "VFX Supervisor", "Comp Supervisor", "Producer", "Post-Supervisor", "Artist"];

export function rolesCan(roles, permission) {
  if (roles.includes("Admin")) return true;
  return (PERMISSIONS[permission] ?? []).some((r) => roles.includes(r));
}

// What this person's Final does: a VFX Supervisor (or Admin) finals the
// task; a Comp Supervisor's Final only marks it comp_approved, flagging it
// for VFX Supervisor sign-off. null = no Final at all.
export function finalStatusFor(roles) {
  if (roles.includes("Admin") || roles.includes("VFX Supervisor")) return "final";
  if (roles.includes("Comp Supervisor")) return "comp_approved";
  return null;
}

export function primaryRole(roles) {
  return ROLE_ORDER.find((r) => roles.includes(r)) ?? "";
}

// { profile, roles, can(permission), isAdmin, isArtistOnly, primaryRole,
//   finalStatus, canFinal(status), canSendToClient(status), canSendToDi(status),
//   canUndoDi(status), canUnfinal(status) }
export function useRole() {
  const { profile } = useAuth();
  const roles = profile?.roles ?? [];
  return {
    profile,
    roles,
    can: (permission) => rolesCan(roles, permission),
    isAdmin: roles.includes("Admin"),
    isArtistOnly: roles.length > 0 && !rolesCan(roles, "studio"),
    primaryRole: primaryRole(roles),
    finalStatus: finalStatusFor(roles),
    // Whether this person's Final would move a task in this status forward
    // (a Comp Supervisor can't re-approve something already comp_approved).
    canFinal: (status) => {
      const next = finalStatusFor(roles);
      // A Comp Supervisor's approval comes before the client sees it, so it
      // doesn't apply to something already out for client review.
      if (next === "comp_approved" && ["client_review", "client_approved", "pending_di"].includes(status)) return false;
      return Boolean(next) && next !== status;
    },
    // Client Review: internal approval that sends the task out to the
    // client before it's finaled. The same people whose Final is final.
    canSendToClient: (status) =>
      finalStatusFor(roles) === "final" && (status === "pending" || status === "comp_approved"),
    // Pending DI Approval: the client has signed off (or we're sending it
    // on anyway); builds the shot's submission folder. Same people as Final.
    canSendToDi: (status) =>
      finalStatusFor(roles) === "final" &&
      ["pending", "comp_approved", "client_review", "client_approved"].includes(status),
    // Undo Pending DI: back to Client Approved. Same people who send it.
    canUndoDi: (status) => finalStatusFor(roles) === "final" && status === "pending_di",
    // Unfinal: takes a finaled task back to Pending so it re-enters Review &
    // Dailies. Anyone but an Artist can undo one.
    canUnfinal: (status) => rolesCan(roles, "unfinal") && status === "final",
  };
}
